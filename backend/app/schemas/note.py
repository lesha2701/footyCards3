from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field

# «Напомнить»: through the hour, this evening (19:00), tomorrow morning (10:00).
Remind = Literal["none", "hour", "evening", "tomorrow"]


class NoteOut(BaseModel):
    id: int
    text: str
    kind: str
    player_id: Optional[int] = None
    player_rating: Optional[int] = None
    route: Optional[str] = None
    remind_at: Optional[datetime] = None
    done: bool
    found: bool = False
    created_at: datetime


class NoteListOut(BaseModel):
    notes: list[NoteOut]
    open_count: int
    max_open: int


class NoteCreateIn(BaseModel):
    text: str = Field(default="", max_length=120)
    player_id: Optional[int] = None
    route: Optional[str] = Field(default=None, max_length=64)
    remind: Remind = "none"


class NoteUpdateIn(BaseModel):
    text: Optional[str] = Field(default=None, max_length=120)
    done: Optional[bool] = None
    remind: Optional[Remind] = None
