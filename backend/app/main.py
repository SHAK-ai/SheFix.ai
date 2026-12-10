import os
import re
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from .graph import build_graph
from .schemas import ChatRequest, ChatResponse, GuideStep


@asynccontextmanager
async def lifespan(app: FastAPI):
    database_url = os.getenv("DATABASE_URL", "").strip()
    if database_url:
        async with AsyncPostgresSaver.from_conn_string(database_url) as saver:
            await saver.setup()
            app.state.graph = build_graph(saver)
            yield
    else:
        default_db = "/tmp/shefix-checkpoints.sqlite" if os.getenv("VERCEL") else "shefix-checkpoints.sqlite"
        async with AsyncSqliteSaver.from_conn_string(os.getenv("SHEFIX_CHECKPOINT_DB", default_db)) as saver:
            app.state.graph = build_graph(saver)
            yield


app = FastAPI(title="SheFix.ai Multi-Agent API", version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("SHEFIX_ALLOWED_ORIGINS", "http://localhost:5173").split(","), allow_credentials=False, allow_methods=["GET", "POST"], allow_headers=["content-type"])


def redact_terminal(value: str, limit: int) -> str:
    text = value[-limit:]
    patterns = [
        (r"-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----", "[REDACTED PRIVATE KEY]"),
        (r"(?i)(authorization\s*[:=]\s*bearer\s+)\S+", r"\1[REDACTED]"),
        (r"(?i)((?:api[_-]?key|access[_-]?token|secret|password|passwd|client_secret)\s*[=:]\s*)(?:\"[^\"]*\"|'[^']*'|[^\s,;]+)", r"\1[REDACTED]"),
        (r"\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16})\b", "[REDACTED TOKEN]"),
        (r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b", "[REDACTED TOKEN]"),
        (r"(?i)(https?://)[^/@\s:]+:[^/@\s]+@", r"\1[REDACTED]@"),
    ]
    for pattern, replacement in patterns:
        text = re.sub(pattern, replacement, text)
    return text


@app.get("/")
@app.get("/health")
async def health():
    return {"status": "ok", "service": "shefix-multi-agent"}


@app.post("/")
@app.post("/chat")
@app.post("/api/chat", response_model=ChatResponse)
async def chat(request: ChatRequest):
    if not os.getenv("GROQ_API_KEY"):
        raise HTTPException(status_code=503, detail="AI supervisor is not configured on the backend.")
    config = {"configurable": {"thread_id": request.thread_id}}
    initial = {"messages": [{"role": "user", "content": redact_terminal(request.message, 8000)}],
               "command": redact_terminal(request.command, 2000), "output": redact_terminal(request.output, 8000),
               "shell": request.shell, "os": request.os}
    try:
        result = await app.state.graph.ainvoke(initial, config)
        return ChatResponse(answer=result.get("answer", ""), summary=result.get("summary", ""),
            steps=[GuideStep(**step) for step in result.get("steps", [])], active_agent="supervisor",
            trace=result.get("trace", []), thread_id=request.thread_id)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"SheFix analysis failed safely ({type(exc).__name__}).") from exc
