import os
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
        async with AsyncSqliteSaver.from_conn_string(os.getenv("SHEFIX_CHECKPOINT_DB", "shefix-checkpoints.sqlite")) as saver:
            app.state.graph = build_graph(saver)
            yield


app = FastAPI(title="SheFix.ai Multi-Agent API", version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("SHEFIX_ALLOWED_ORIGINS", "http://localhost:5173").split(","), allow_credentials=False, allow_methods=["GET", "POST"], allow_headers=["content-type"])


@app.get("/health")
async def health():
    return {"status": "ok", "service": "shefix-multi-agent"}


@app.post("/api/chat", response_model=ChatResponse)
async def chat(request: ChatRequest):
    if not os.getenv("GROQ_API_KEY"):
        raise HTTPException(status_code=503, detail="AI supervisor is not configured on the backend.")
    config = {"configurable": {"thread_id": request.thread_id}}
    initial = {"messages": [{"role": "user", "content": request.message}], "command": request.command,
               "output": request.output, "shell": request.shell, "os": request.os}
    try:
        result = await app.state.graph.ainvoke(initial, config)
        return ChatResponse(answer=result.get("answer", ""), summary=result.get("summary", ""),
            steps=[GuideStep(**step) for step in result.get("steps", [])], active_agent="supervisor",
            trace=result.get("trace", []), thread_id=request.thread_id)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"SheFix analysis failed safely ({type(exc).__name__}).") from exc
