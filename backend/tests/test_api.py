import os
import asyncio
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage, HumanMessage
from langgraph.checkpoint.memory import MemorySaver
from backend.app import graph as graph_module
from backend.app.main import app, redact_terminal
from backend.app.graph import official_docs_for_cli, route, supervise


def test_health_and_missing_groq_configuration():
    os.environ.pop("GROQ_API_KEY", None)
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        response = client.post("/api/chat", json={"thread_id": "test-thread-1234", "message": "Help", "command": "npm test"})
        assert response.status_code == 503
        assert "not configured" in response.json()["detail"]


def test_request_schema_rejects_invalid_thread_id():
    with TestClient(app) as client:
        response = client.post("/api/chat", json={"thread_id": "x", "message": "Help"})
        assert response.status_code == 422


def test_backend_redacts_secrets_before_graph_processing():
    text = redact_terminal("GROQ_API_KEY=gsk_examplesecret Authorization: Bearer abcdefghijklmnop", 8000)
    assert "gsk_examplesecret" not in text
    assert "abcdefghijklmnop" not in text
    assert text.count("[REDACTED]") == 2


def test_supervisor_routes_errors_and_documentation_tool_is_allowlisted():
    state = {"messages": [{"role": "user", "content": "Explain npm failure"}]}
    assert route(state)["route"] == "diagnosis"
    assert "docs.npmjs.com" in official_docs_for_cli.invoke({"cli": "npm run build"})
    assert "No verified official docs" in official_docs_for_cli.invoke({"cli": "unknown-tool"})


def test_complete_langgraph_supervisor_flow_with_stubbed_models(monkeypatch):
    class StubModel:
        def bind_tools(self, tools):
            return self

        def invoke(self, messages):
            return AIMessage(content='{"summary":"Build failed","answer":"Check the first error line.","steps":[{"title":"Read the error","explanation":"Find the first failure."}]}')

    monkeypatch.setattr(graph_module, "_model", lambda: StubModel())
    workflow = graph_module.build_graph(MemorySaver())
    result = asyncio.run(workflow.ainvoke(
        {"messages": [{"role": "user", "content": "Explain npm failure"}], "command": "npm run build", "output": "error", "shell": "PowerShell", "os": "Windows"},
        {"configurable": {"thread_id": "test-thread-graph-123"}},
    ))
    assert result["summary"] == "Build failed"
    assert result["trace"] == ["supervisor", "diagnosis-agent", "supervisor-review"]
    assert len(result["steps"]) == 1


def test_supervisor_normalizes_persisted_multi_agent_history(monkeypatch):
    captured = []

    class StubModel:
        def invoke(self, messages):
            captured.extend(messages)
            return AIMessage(content='{"summary":"Follow-up","answer":"Check the listed npm scripts.","steps":[]}')

    monkeypatch.setattr(graph_module, "_model", lambda: StubModel())
    supervise({
        "messages": [
            HumanMessage(content="Help with npm start"),
            AIMessage(content="Diagnosis: start script is missing"),
            AIMessage(content="Supervisor: check package.json"),
            HumanMessage(content="What did we find?"),
            AIMessage(content="Diagnosis: npm did not find start"),
        ],
        "diagnosis": "The start script is missing",
        "command": "npm start",
    })
    transcript = captured[1:]
    roles = [message.type for message in transcript]
    assert all(left != right for left, right in zip(roles, roles[1:]))
    assert "Supervisor: check package.json" in transcript[1].content


def test_supervisor_drops_force_repair_commands(monkeypatch):
    class StubModel:
        def invoke(self, messages):
            return AIMessage(content='{"summary":"Missing npm script","answer":"Check available scripts first.","steps":[{"title":"List scripts","explanation":"This shows scripts configured in package.json.","command":"npm audit fix --force"}]}')

    monkeypatch.setattr(graph_module, "_model", lambda: StubModel())
    result = supervise({"messages": [], "diagnosis": "unknown tool could not be found"})
    assert result["steps"][0]["command"] is None
    assert result["steps"][0]["risky"] is True


def test_missing_npm_script_uses_beginner_safe_windows_steps(monkeypatch):
    class StubModel:
        def invoke(self, messages):
            return AIMessage(content='{"summary":"Build failed","answer":"Try editing the project.","steps":[{"title":"Edit files","explanation":"Use nano.","command":"nano package.json"}]}')

    monkeypatch.setattr(graph_module, "_model", lambda: StubModel())
    result = supervise({"messages": [], "command": "npm run build", "output": "Missing script: build", "shell": "PowerShell"})
    assert result["steps"][0]["command"] == "npm run"
    assert all("nano" not in (step["explanation"] + (step["command"] or "")).lower() for step in result["steps"])
