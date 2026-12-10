from typing import Literal
from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=8000)
    thread_id: str = Field(min_length=8, max_length=128)
    command: str = Field(default="", max_length=2000)
    output: str = Field(default="", max_length=8000)
    shell: str = Field(default="unknown", max_length=80)
    os: str = Field(default="unknown", max_length=80)


class GuideStep(BaseModel):
    title: str
    explanation: str
    command: str | None = None
    risky: bool = False


class ChatResponse(BaseModel):
    answer: str
    summary: str
    steps: list[GuideStep]
    active_agent: Literal["supervisor", "diagnosis", "documentation"]
    trace: list[str]
    thread_id: str
