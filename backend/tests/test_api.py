import os
import asyncio
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import MemorySaver
from backend.app import graph as graph_module
from backend.app.main import app
from backend.app.graph import official_docs_for_cli, route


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
