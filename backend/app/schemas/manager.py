from typing import Literal, Optional

from pydantic import BaseModel, Field


class ManagerFoundIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)


class ManagerClubUpdateIn(BaseModel):
    name: Optional[str] = Field(default=None, max_length=64)
    formation: Optional[str] = Field(default=None, max_length=8)
    style: Optional[str] = Field(default=None, max_length=16)
    academy_card_id: Optional[int] = None
    clear_academy: bool = False
    prospect_starts: Optional[bool] = None
    # Which «Академия» slot academy_card_id / clear_academy is for (1 or 2).
    academy_slot: int = Field(default=1, ge=1, le=4)
    # The head coach sets the tactics (True) or the president himself (False).
    coach_auto: Optional[bool] = None


class ManagerOfferIn(BaseModel):
    user_id: int
    wage: int = Field(ge=0)
    seasons: int = 1
    fee: int = Field(default=0, ge=0)
    kind: Optional[Literal["sign", "transfer", "loan"]] = None
    # «Мой игрок» or the user's «Воспитанник Академии».
    subject: Literal["player", "prospect", "graduate"] = "player"


class ManagerRespondIn(BaseModel):
    accept: bool


class ManagerMarketIn(BaseModel):
    open: bool
    subject: Literal["player", "prospect", "graduate"] = "player"


class ManagerNpcIn(BaseModel):
    player_id: int
    kind: Literal["buy", "loan"]
    seasons: int = 1


class ManagerRenewIn(BaseModel):
    wage: int = Field(ge=0)
    seasons: int = Field(ge=1, le=3)


class ManagerExtendIn(BaseModel):
    seasons: int = Field(default=1, ge=1, le=3)


class ManagerLookIn(BaseModel):
    shape: Optional[str] = Field(default=None, max_length=32)
    symbol: Optional[str] = Field(default=None, max_length=32)
    color: Optional[str] = Field(default=None, max_length=16)
    color2: Optional[str] = Field(default=None, max_length=16)
    kit: Optional[str] = Field(default=None, max_length=32)
    kit_color: Optional[str] = Field(default=None, max_length=16)
    kit_color2: Optional[str] = Field(default=None, max_length=16)
    frame: Optional[str] = Field(default=None, max_length=32)
    theme: Optional[str] = Field(default=None, max_length=32)
    rim: Optional[str] = Field(default=None, max_length=32)
    fx: Optional[str] = Field(default=None, max_length=32)
    stands: Optional[str] = Field(default=None, max_length=32)
    poster: Optional[str] = Field(default=None, max_length=32)
    finish: Optional[str] = Field(default=None, max_length=32)


class ManagerStadiumNameIn(BaseModel):
    name: Optional[str] = Field(default=None, max_length=64)


class ManagerDealIn(BaseModel):
    option: Optional[str] = Field(default=None, max_length=32)
    seasons: int = Field(default=1, ge=1, le=10)
    amount: Optional[int] = Field(default=None, ge=0)


class ManagerTicketsIn(BaseModel):
    pct: int = Field(ge=0, le=1000)


class ManagerPlanIn(BaseModel):
    code: str = Field(min_length=1, max_length=32)


class ManagerEventChoiceIn(BaseModel):
    option: str = Field(min_length=1, max_length=32)


class ManagerLoanIn(BaseModel):
    amount: int = Field(ge=0)
    seasons: int = Field(default=1, ge=1, le=10)


class ManagerRepayIn(BaseModel):
    amount: Optional[int] = Field(default=None, ge=0)


class ManagerSharesIn(BaseModel):
    shares: int = Field(ge=1, le=100_000)


class ManagerShareListIn(BaseModel):
    shares: int = Field(ge=0, le=100_000)
    price: int = Field(ge=0, le=10_000_000_000)


class ManagerBondIssueIn(BaseModel):
    units: int = Field(ge=1, le=10_000)
    rate_pct: float = Field(ge=0, le=100)
    seasons: int = Field(default=1, ge=1, le=10)


class ManagerBondBuyIn(BaseModel):
    units: int = Field(ge=1, le=10_000)


class ManagerStaffHireIn(BaseModel):
    resident_id: int
    role: str = Field(max_length=16)


class ManagerStaffNameIn(BaseModel):
    role: Literal["assistant", "analyst"]
    name: str = Field(max_length=40)


class ManagerAssistantRulesIn(BaseModel):
    limit: Optional[int] = Field(default=None, ge=0)
    sponsor: Optional[bool] = None
    kit: Optional[bool] = None
    fill: Optional[bool] = None
    renew_min_rating: Optional[int] = Field(default=None, ge=0, le=99)
    renew_max_wage: Optional[int] = Field(default=None, ge=0)
    decline_below_pct: Optional[int] = Field(default=None, ge=0, le=300)
    events: Optional[Literal["safe", "balanced", "bold", "off"]] = None
    plan: Optional[Literal["auto", "normal", "off"]] = None
    transfer_limit: Optional[int] = Field(default=None, ge=0)
    renew_limit: Optional[int] = Field(default=None, ge=0)
    min_sale: Optional[int] = Field(default=None, ge=0)
    keep: Optional[list[str]] = Field(default=None, max_length=20)
    mode: Optional[Literal["act", "advise"]] = None


class ManagerBudgetIn(BaseModel):
    alloc: dict[str, int] = Field(default_factory=dict, max_length=10)


class ManagerDirectorBudgetIn(BaseModel):
    budget: int = Field(ge=0)


class ManagerDealCheckIn(BaseModel):
    kind: Literal["live", "npc"]
    target_id: int
    fee: int = Field(default=0, ge=0)
    wage: int = Field(default=0, ge=0)


class ManagerFilialOpenIn(BaseModel):
    region: str = Field(min_length=2, max_length=24)
    country: str = Field(min_length=2, max_length=32)


class ManagerFilialBuildIn(BaseModel):
    code: str = Field(min_length=2, max_length=16)


class ManagerFreeAgentIn(BaseModel):
    """«Свободные агенты»: the index in the club's season list."""
    index: int = Field(ge=0, le=40)


class ManagerFilialPickIn(BaseModel):
    """index of the candidate, or null to let the whole release go."""
    index: Optional[int] = Field(default=None, ge=0, le=9)


class ManagerAlumnusPriceIn(BaseModel):
    """null takes him off the presidents' market."""
    price: Optional[int] = Field(default=None, ge=0)


class ManagerFilialNameIn(BaseModel):
    name: str = Field(min_length=2, max_length=24)


class ManagerFilialSkinIn(BaseModel):
    code: Optional[str] = Field(default=None, max_length=16)


class ManagerScoutTripIn(BaseModel):
    """«Скаутская миссия»: the president's brief."""
    region: str = Field(min_length=2, max_length=24)
    country: str = Field(min_length=2, max_length=32)
    line: Literal["GK", "DEF", "MID", "FWD"]
    profile: Literal["young", "ready"]
    length: Literal["short", "long"]


class ManagerScoutRealIn(BaseModel):
    keep: bool


class ManagerCaptainIn(BaseModel):
    key: Optional[str] = Field(default=None, max_length=32)


class ManagerScoutNetIn(BaseModel):
    """«Сеть скаутов»: a regional scout's brief."""
    region: str = Field(min_length=2, max_length=24)
    country: str = Field(min_length=2, max_length=32)
    line: Literal["GK", "DEF", "MID", "FWD", "any"] = "any"


class ManagerScoutNetFireIn(BaseModel):
    region: str = Field(min_length=2, max_length=24)


class ManagerScoutNetSignIn(BaseModel):
    index: int = Field(ge=0, le=20)


class ManagerLoanOfferIn(BaseModel):
    """«Аренда молодых»: the alumnus and the club he goes to."""
    alumnus_id: int = Field(ge=1)
    club_id: int = Field(ge=1)


class ManagerLoanAnswerIn(BaseModel):
    alumnus_id: int = Field(ge=1)
    accept: bool


class ManagerStadiumBuildIn(BaseModel):
    """«Стадион по секциям»: the section to build."""
    code: Literal["vip", "fan", "roof"]


class ManagerTalkTerms(BaseModel):
    """«Переговоры»: the clauses on the table (unknown keys are ignored)."""
    wage: Optional[int] = None
    seasons: Optional[int] = None
    signing: Optional[int] = None
    title_bonus: Optional[int] = None
    release: Optional[int] = None
    budget: Optional[int] = None
    role: Optional[int] = None
    goal: Optional[int] = None
    goal_bonus: Optional[int] = None
    promo_bonus: Optional[int] = None
    text: Optional[str] = Field(default=None, max_length=140)


class ManagerTalkOpenIn(BaseModel):
    """Open talks with a coach of the market or a catalog footballer's agent."""
    subject: Literal["coach", "npc"]
    ref_id: int
    kind: Optional[Literal["buy", "loan"]] = None
    terms: ManagerTalkTerms = ManagerTalkTerms()


class ManagerTalkOfferIn(BaseModel):
    terms: ManagerTalkTerms
    version: Optional[int] = None


class ManagerTalkAcceptIn(BaseModel):
    version: Optional[int] = None


class ManagerCoachStartIn(BaseModel):
    """«Карьера тренера»: the philosophy (one of the characters)."""
    trait: str = Field(max_length=16)


class ManagerCoachSeekingIn(BaseModel):
    on: bool


class ManagerCoachInjuryIn(BaseModel):
    """A user-coach's call on an injury: rest | rush | play."""
    key: str = Field(max_length=64)
    decision: str = Field(max_length=8)


class ManagerCoachOrdersIn(BaseModel):
    """A user-coach's tactics for the club he coaches."""
    formation: Optional[str] = Field(default=None, max_length=8)
    style: Optional[str] = Field(default=None, max_length=16)
    plan: Optional[str] = Field(default=None, max_length=16)
    # The starting XI (entry keys of the club's squad); [] = the XI by rating.
    lineup: Optional[list[str]] = Field(default=None, max_length=11)
