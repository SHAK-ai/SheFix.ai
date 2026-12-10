import os
import re
from typing import Annotated, TypedDict
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage
from langchain_core.tools import tool
from langchain_groq import ChatGroq
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages
from langgraph.prebuilt import ToolNode


@tool
def official_docs_for_cli(cli: str) -> str:
    """Return official documentation entry points for common terminal tools."""
    docs = {
        "git": "https://git-scm.com/docs",
        "npm": "https://docs.npmjs.com/cli/",
        "node": "https://nodejs.org/docs/latest/api/",
        "python": "https://docs.python.org/3/using/cmdline.html",
        "pip": "https://pip.pypa.io/en/stable/cli/",
        "docker": "https://docs.docker.com/reference/cli/docker/",
        "gh": "https://cli.github.com/manual/",
    }
    key = cli.strip().lower().split()[0] if cli.strip() else ""
    return docs.get(key, "No verified official docs mapping. Ask the user to name the tool before recommending commands.")


class SheFixState(TypedDict, total=False):
    messages: Annotated[list[BaseMessage], add_messages]
    command: str
    output: str
    shell: str
    os: str
    route: str
    diagnosis: str
    docs: str
    answer: str
    summary: str
    steps: list[dict]
    trace: list[str]


def _model(temperature: float = 0.1):
    key = os.getenv("GROQ_API_KEY")
    if not key:
        raise RuntimeError("GROQ_API_KEY is not configured")
    return ChatGroq(api_key=key, model=os.getenv("GROQ_MODEL", "openai/gpt-oss-120b"), temperature=temperature)


def route(state: SheFixState) -> SheFixState:
    last_message = state.get("messages", [])[-1] if state.get("messages") else ""
    message = last_message.content if hasattr(last_message, "content") else last_message.get("content", "") if isinstance(last_message, dict) else str(last_message)
    text = str(message).lower()
    route_name = "documentation" if any(k in text for k in ("docs", "documentation", "official link", "where can i read")) else "diagnosis"
    return {"route": route_name, "trace": ["supervisor"]}


def diagnose(state: SheFixState) -> SheFixState:
    llm = _model().bind_tools([official_docs_for_cli])
    prompt = SystemMessage(content=("You are SheFix.ai diagnosis agent. Diagnose only the supplied terminal failure. "
        "Never invent flags. Never run commands. Give beginner plain-language root cause and safe steps. "
        "Use official_docs_for_cli when docs are needed. Respond as JSON with summary, answer, steps. "
        "Steps must be short, numbered through an array, and include exact commands only when confident."))
    user = HumanMessage(content=f"Shell={state.get('shell')} OS={state.get('os')}\nCommand: {state.get('command')}\nOutput: {state.get('output')}\nQuestion: {state.get('messages', [])[-1].content if state.get('messages') else ''}")
    response = llm.invoke([prompt, user])
    return {"messages": [response], "diagnosis": str(response.content), "trace": state.get("trace", []) + ["diagnosis-agent"]}


def documentation(state: SheFixState) -> SheFixState:
    result = official_docs_for_cli.invoke({"cli": state.get("command", "")})
    return {"docs": result, "diagnosis": f"Verified documentation: {result}", "trace": state.get("trace", []) + ["documentation-agent"]}


def _model_history(messages: list[BaseMessage]) -> list[BaseMessage]:
    """Collapse adjacent same-role graph messages before sending them to chat APIs.

    Each SheFix turn stores a diagnosis and a supervisor answer, so persisted
    LangGraph history naturally contains adjacent assistant messages. Some
    OpenAI-compatible providers reject that sequence as a malformed transcript.
    """
    normalized: list[BaseMessage] = []
    for message in messages[-12:]:
        if isinstance(message, HumanMessage):
            current: BaseMessage = HumanMessage(content=str(message.content))
        elif isinstance(message, AIMessage) and not getattr(message, "tool_calls", []):
            current = AIMessage(content=str(message.content))
        else:
            continue
        if normalized and type(normalized[-1]) is type(current):
            prior = normalized.pop()
            normalized.append(type(current)(content=f"{prior.content}\n\n{current.content}"))
        else:
            normalized.append(current)
    return normalized[-6:]


def supervise(state: SheFixState) -> SheFixState:
    prompt = SystemMessage(content=("You are SheFix.ai's supervisor and safety reviewer. Turn the specialist result into a "
        "clear answer for a complete beginner. Keep steps to at most 3, prefer inspection before changes, do not invent "
        "commands, and flag risk. Never recommend force flags, deletion, killing processes, privilege escalation, "
        "or broad automatic repairs. For an npm missing-script error, first recommend `npm run` to list scripts and "
        "check package.json; do not recommend installing or auditing packages. Return JSON: "
        "summary, answer, steps[{title,explanation,command,risky}]. Keep all commands short and non-destructive."))
    history = _model_history(state.get("messages", []))
    response = _model().invoke([prompt, *history, HumanMessage(content=f"Specialist result: {state.get('diagnosis','')}\nDocs: {state.get('docs','')}")])
    import json
    raw = str(response.content)
    try:
        data = json.loads(raw[raw.find("{"):raw.rfind("}") + 1])
        steps = data.get("steps", [])[:3]
        safe_steps = []
        for item in steps:
            if not isinstance(item, dict):
                continue
            command = str(item.get("command") or "").strip()
            dangerous = bool(re.search(r"(?:--force|\bforce\b|\brm\b|\bdel\b|\bremove-item\b|\bkill\b|\bstop-process\b|\bsudo\b|\bformat\b|\breset\s+--hard\b|\baudit\s+fix)", command, re.I))
            if dangerous:
                command = ""
            safe_steps.append({
                "title": str(item.get("title", "Next step"))[:160],
                "explanation": str(item.get("explanation", "Follow this step and check the result."))[:1200],
                "command": command[:500] or None,
                "risky": bool(item.get("risky", False)) or dangerous,
            })
        steps = safe_steps
        summary = str(data.get("summary", "Terminal issue analyzed"))[:400]
        answer = str(data.get("answer", "Please inspect the error output and try the verified steps."))[:5000]
        context = f"{state.get('command', '')} {state.get('output', '')} {state.get('diagnosis', '')}".lower()
        if "missing script" in context and "npm" in context:
            summary = "npm could not find the requested script"
            answer = "The script name after `npm run` is not listed in this project's package.json. First check the available names, then use the exact one shown there."
            steps = [
                {"title": "List the scripts this project already has", "explanation": "Run this from the project folder. It only displays the script names and does not change files.", "command": "npm run", "risky": False},
                {"title": "Check the scripts in package.json", "explanation": "In VS Code's Explorer, click package.json and find the `scripts` section. Compare the name you typed with the names listed there. Don't add a new script unless the project instructions tell you what it should run.", "command": None, "risky": False},
                {"title": "Retry using a listed script name", "explanation": "Use the exact script name from the list. For example, if you see `build`, run `npm run build`. If no matching script exists, ask the project owner which one to use.", "command": None, "risky": False},
            ]
    except Exception:
        steps, summary, answer = [], "Terminal issue analyzed", raw[:5000]
    return {"messages": [AIMessage(content=answer)], "answer": answer, "summary": summary,
            "steps": steps, "trace": state.get("trace", []) + ["supervisor-review"]}


def build_graph(checkpointer):
    graph = StateGraph(SheFixState)
    graph.add_node("route", route)
    graph.add_node("diagnosis", diagnose)
    graph.add_node("documentation", documentation)
    graph.add_node("supervisor", supervise)
    graph.add_node("tools", ToolNode([official_docs_for_cli]))
    graph.add_edge(START, "route")
    graph.add_conditional_edges("route", lambda state: state["route"], {"diagnosis": "diagnosis", "documentation": "documentation"})
    graph.add_conditional_edges("diagnosis", lambda state: "tools" if state.get("messages") and getattr(state["messages"][-1], "tool_calls", []) else "supervisor", {"tools": "tools", "supervisor": "supervisor"})
    graph.add_edge("tools", "supervisor")
    graph.add_edge("documentation", "supervisor")
    graph.add_edge("supervisor", END)
    return graph.compile(checkpointer=checkpointer)
