from app.models.admin_action import AdminAction
from app.models.arena_cup import ArenaCupRun
from app.models.auction import AgentLicense, AuctionBid, AuctionLot
from app.models.badge import Badge, UserBadge
from app.models.blackjack import BlackjackMatch
from app.models.lucky_board import LuckyBoardSpin
from app.models.card import CardStarLedger, UserCard
from app.models.user_note import UserNote
from app.models.card_path import AcademyLedger, UserAcademy, CardPath, PathAttemptPurchase, PathPrestigeLedger, PathStage, PathStageTask, PathTalent, PathXpEvent
from app.models.card_skill import CardSkill, CardSkillLedger, UserSkillToken
from app.models.career import CareerClub, CareerParticipant, CareerProfile, CareerSeason, Friendship
from app.models.lifestyle import LifestyleItem, UserLifestyleItem
from app.models.club_base import ClubBaseLedger, UserBaseCosmetic, UserClubBase
from app.models.club_derby import ClubDerby, ClubDerbyEntry, ClubDerbyTap, ClubDerbyWeek
from app.models.town import TownLedger, TownResident, TownVisit, TownWeek, TownWeekResult, UserTownSeasonItem, UserTownVilla, UserTownVillaItem, UserTown, UserTownHouse, UserTownJob, UserTownQuest, UserTownResident
from app.models.manager_club import (
    ManagerClub,
    ManagerContract,
    ManagerCosmetic,
    ManagerLeague,
    ManagerCup,
    ManagerDeal,
    ManagerEvent,
    ManagerFriendly,
    ManagerLedger,
    ManagerLoan,
    ManagerMerch,
    ManagerMove,
    ManagerShare,
    ManagerStock,
    ManagerTrade,
    ManagerBond,
    ManagerBondHolding,
    ManagerCoach,
    ManagerNegotiation,
    ManagerNpc,
    ManagerSeason,
    ManagerValueHistory,
)
from app.models.manager_filial import ManagerAlumniTrade, ManagerAlumnus, ManagerFilial, ManagerScoutTrip
from app.models.my_player import MyPlayer, MyPlayerDuel
from app.models.academy_prospect import AcademyProspect, ProspectDuel, ProspectLedger
from app.models.my_player_extras import MyPlayerEdition, MyPlayerGift, MyPlayerPortraitOrder, MyPlayerSponsorContract
from app.models.newbie import NewbieProgress
from app.models.comeback_gift import ComebackGift
from app.models.beach_cup import BeachCup
from app.models.stars_patron import StarsPatronAward
from app.models.pigball_league import PigballLeagueGroup, PigballLeagueMember
from app.models.streak_reward import StreakReward
from app.models.loyalty import LoyaltyReward
from app.models.player_career import (
    PlayerCareerCup,
    PlayerCareerGoldenBall,
    PlayerCareerMonthStat,
    PlayerCareerSeason,
    PlayerCareerClubRecord,
    PlayerCareerFriendLeague,
    PlayerCareerFriendMember,
    PlayerCareerWeekStat,
    PlayerCareerWeeklyClaim,
)
from app.models.card_collection import CardCollection, UserCollectionReward
from app.models.card_upgrade import CardUpgradeAttempt, CardUpgradeRule
from app.models.club import Club, ClubJoinRequest, ClubMember
from app.models.club_budget import ClubBudgetTransaction
from app.models.club_card import ClubCard
from app.models.club_card_availability import ClubCardAvailability
from app.models.club_coach_card import ClubCoachCard
from app.models.club_daily_claim import ClubDailyClaim
from app.models.club_emblem import ClubDonation, ClubEmblemItem, ClubEmblemUnlock, ClubStarTransaction
from app.models.club_wall import ClubPost
from app.models.club_reward import ClubRewardClaim, ClubRewardGrant, ClubShopItem, ClubShopPurchase
from app.models.club_quest import ClubQuestCompletion, ClubQuestTemplate
from app.models.weekly_event import (
    ClubRaid,
    ClubRaidAttack,
    MatchDayFixture,
    MatchDayPrediction,
    WeeklyCupResult,
    WeeklyCupWeek,
)
from app.models.club_war import ClubWar, ClubWarRound
from app.models.club_league import ClubLeagueResult, ClubLeagueWeek, ClubSeasonResult
from app.models.club_lineup import ClubLineup, ClubLineupCard
from app.models.club_pack import ClubPack, ClubPackRarityProbability
from app.models.club_pack_opening import ClubPackOpening, ClubPackOpeningCard
from app.models.coach import Coach, CoachBoost
from app.models.coin_package import CoinPackage
from app.models.daily_reward import DailyReward
from app.models.free_kick_challenge import FreeKickChallengeEntry
from app.models.game import GameSession, MemoryGameRound
from app.models.game_config import GameConfig
from app.models.gift import Gift, GiftSet, GiftTransfer
from app.models.profile_respect import ProfileRespect
from app.models.league import LeagueTier, UserLeagueRewardClaim
from app.models.lineup import Lineup, LineupCard
from app.models.match import Match, MatchEvent
from app.models.notification import Notification
from app.models.pack import Pack, PackOpening, PackOpeningCard, PackRarityProbability, StarsInvoice
from app.models.penalty import PenaltyMatch
from app.models.personal_squad import PersonalSquad, PersonalSquadCard
from app.models.player_tournament import (
    PlayerTournament, PlayerTournamentMatch, PlayerTournamentParticipant, PlayerTournamentQueue,
    PlayerTournamentQueueEntry, PlayerTournamentQueueState, PlayerTournamentResult, PlayerTournamentStanding,
)
from app.models.player import Player
from app.models.stratego import StrategoMatch, StrategoQueueEntry
from app.models.mordoboi import MordoboiMatch, MordoboiQueueEntry
from app.models.anniversary import AnniversaryClaim, AnniversaryMember
from app.models.fan_battle import FanBattleLedger, FanBattleMember
from app.models.halloween import HalloweenLedger, HalloweenWallet
from app.models.winter import WinterLedger, WinterWallet
from app.models.kontra import KontraBattle, KontraGear
from app.models.magic import MagicRun
from app.models.weekly_top import WeeklyTopAward, WeeklyTopRun
from app.models.card_offer import CardOffer, CardOfferPurchase, CardOfferReservation, CardOfferView
from app.models.server_error import ServerError
from app.models.magnate import MagnateMatch, MagnateSeat
from app.models.task import TaskActivity, TaskChestClaim, TaskDefinition, UserTask
from app.models.tournament_queue import TournamentQueue, TournamentQueueEntry, TournamentQueueState
from app.models.tournament import Tournament, TournamentClub
from app.models.tournament_match import TournamentMatch
from app.models.tournament_standing import TournamentClubStanding
from app.models.tournament_result import TournamentClubResult
from app.models.tournament_simulation_slot_log import TournamentSimulationSlotLog
from app.models.trade import TradeOffer, TradeOfferCard, TradeWish
from app.models.transaction import CoinTransaction
from app.models.trophy import TrophyDefinition, UserTrophy
from app.models.wheel import WheelPrize, WheelSpin
from app.models.user import User
from app.models.user_activity import SectionTimeDaily, UserDailyActivity
from app.models.stars_payment_receipt import StarsPaymentReceipt
from app.models.duel import DuelHistory, PlayerRivalry
from app.models.equipment import EquipmentCollection, EquipmentItem, UserEquipment
from app.models.muse import Muse, MuseAccessory, MuseCollection, MuseDailyClaim, MuseDate, UserMuse, UserMuseAccessory
from app.models.mascot import (
    MascotBackground,
    MascotDailyCare,
    MascotDailyQuest,
    MascotFeeding,
    MascotFood,
    MascotOutfit,
    MascotSpecies,
    UserMascot,
    UserMascotBackground,
    UserMascotOutfit,
)
from app.models.monetization import (
    Artifact,
    ClubSubscription,
    Cosmetic,
    LoginCalendarBonusClaim,
    LoginCalendarDay,
    Season,
    SeasonClaim,
    SeasonLevel,
    SeasonProgress,
    StarterOfferPurchase,
    UserArtifact,
    UserCosmetic,
)
from app.models.user_coach_card import UserCoachCard
from app.models.stadium import Stadium
from app.models.user_stadium_card import UserStadiumCard
from app.models.club_stadium_card import ClubStadiumCard

__all__ = [
    "MascotBackground",
    "MascotDailyCare",
    "MascotDailyQuest",
    "MascotFeeding",
    "MascotFood",
    "MascotOutfit",
    "MascotSpecies",
    "UserMascot",
    "UserMascotBackground",
    "UserMascotOutfit",
    "AcademyProspect",
    "ProspectDuel",
    "ProspectLedger",
    "AnniversaryClaim",
    "AnniversaryMember",
    "ArenaCupRun",
    "FanBattleLedger",
    "FanBattleMember",
    "HalloweenLedger",
    "HalloweenWallet",
    "WinterLedger",
    "WinterWallet",
    "ManagerClub",
    "ManagerContract",
    "ManagerLeague",
    "ManagerCoach",
    "ManagerNegotiation",
    "ManagerNpc",
    "ManagerFilial",
    "ManagerScoutTrip",
    "ManagerAlumnus",
    "ManagerAlumniTrade",
    "ManagerSeason",
    "ManagerCosmetic",
    "ManagerCup",
    "ManagerDeal",
    "ManagerEvent",
    "ManagerFriendly",
    "ManagerLedger",
    "ManagerLoan",
    "ManagerMerch",
    "ManagerMove",
    "ManagerShare",
    "ManagerStock",
    "ManagerTrade",
    "ManagerBond",
    "ManagerBondHolding",
    "ManagerValueHistory",
    "AdminAction",
    "BlackjackMatch",
    "LuckyBoardSpin",
    "StrategoMatch",
    "MordoboiMatch",
    "KontraBattle",
    "KontraGear",
    "WeeklyTopAward",
    "WeeklyTopRun",
    "CardOffer",
    "CardOfferPurchase",
    "CardOfferReservation",
    "CardOfferView",
    "ServerError",
    "MordoboiQueueEntry",
    "StrategoQueueEntry",
    "Badge",
    "UserBadge",
    "UserCard",
    "CardStarLedger",
    "CardPath",
    "PathAttemptPurchase",
    "PathPrestigeLedger",
    "UserAcademy",
    "UserClubBase",
    "ClubDerby",
    "ClubDerbyEntry",
    "ClubDerbyTap",
    "ClubDerbyWeek",
    "UserTown",
    "UserTownHouse",
    "UserTownJob",
    "TownResident",
    "UserTownResident",
    "UserTownQuest",
    "TownVisit",
    "TownWeek",
    "TownWeekResult", "UserTownSeasonItem", "UserTownVilla", "UserTownVillaItem",
    "TownLedger",
    "ClubBaseLedger",
    "UserBaseCosmetic",
    "AcademyLedger",
    "PathStage",
    "PathStageTask",
    "PathTalent",
    "PathXpEvent",
    "CardCollection",
    "UserCollectionReward",
    "CardUpgradeAttempt",
    "CardUpgradeRule",
    "Club",
    "ClubJoinRequest",
    "ClubMember",
    "ClubBudgetTransaction",
    "ClubCard",
    "ClubCardAvailability",
    "ClubCoachCard",
    "ClubDailyClaim",
    "ClubDonation",
    "ClubEmblemItem",
    "ClubEmblemUnlock",
    "ClubStarTransaction",
    "ClubPost",
    "ClubWar",
    "ClubWarRound",
    "ClubSeasonResult",
    "ClubQuestCompletion",
    "ClubRaid",
    "ClubRaidAttack",
    "MatchDayFixture",
    "MatchDayPrediction",
    "WeeklyCupResult",
    "WeeklyCupWeek",
    "ClubQuestTemplate",
    "ClubRewardClaim",
    "ClubRewardGrant",
    "ClubShopItem",
    "ClubShopPurchase",
    "ClubLeagueResult",
    "ClubLeagueWeek",
    "ClubLineup",
    "ClubLineupCard",
    "ClubPack",
    "ClubPackRarityProbability",
    "ClubPackOpening",
    "ClubPackOpeningCard",
    "Coach",
    "CoachBoost",
    "CoinPackage",
    "DailyReward",
    "FreeKickChallengeEntry",
    "GameSession",
    "MemoryGameRound",
    "GameConfig",
    "Gift",
    "GiftSet",
    "LeagueTier",
    "UserLeagueRewardClaim",
    "Lineup",
    "LineupCard",
    "Match",
    "MatchEvent",
    "Notification",
    "Pack",
    "PackOpening",
    "PackOpeningCard",
    "PackRarityProbability",
    "StarsInvoice",
    "PenaltyMatch",
    "PersonalSquad",
    "PersonalSquadCard",
    "PlayerTournament",
    "PlayerTournamentMatch",
    "PlayerTournamentParticipant",
    "PlayerTournamentQueue",
    "PlayerTournamentQueueEntry",
    "PlayerTournamentQueueState",
    "PlayerTournamentResult",
    "PlayerTournamentStanding",
    "Player",
    "TaskDefinition",
    "TaskActivity",
    "TaskChestClaim",
    "UserTask",
    "TradeOffer",
    "TradeOfferCard",
    "TradeWish",
    "TournamentQueue",
    "TournamentQueueEntry",
    "TournamentQueueState",
    "Tournament",
    "TournamentClub",
    "TournamentMatch",
    "TournamentClubStanding",
    "TournamentClubResult",
    "TournamentSimulationSlotLog",
    "CoinTransaction",
    "TrophyDefinition",
    "UserTrophy",
    "WheelPrize",
    "WheelSpin",
    "User",
    "SectionTimeDaily",
    "UserDailyActivity",
    "StarsPaymentReceipt",
    "ClubSubscription",
    "Cosmetic",
    "LoginCalendarBonusClaim",
    "LoginCalendarDay",
    "Season",
    "SeasonClaim",
    "SeasonLevel",
    "SeasonProgress",
    "StarterOfferPurchase",
    "UserCosmetic",
    "Artifact",
    "UserArtifact",
    "EquipmentCollection",
    "EquipmentItem",
    "UserEquipment",
    "UserCoachCard",
    "Stadium",
    "UserStadiumCard",
    "ClubStadiumCard",
    "CardSkill",
    "CardSkillLedger",
    "UserSkillToken",
    "CareerSeason",
    "CareerParticipant",
    "Friendship",
    "MyPlayer",
    "MyPlayerDuel",
    "NewbieProgress",
    "StreakReward",
    "LoyaltyReward",
    "LifestyleItem",
    "UserLifestyleItem",
    "PlayerCareerSeason",
    "PlayerCareerCup",
    "PlayerCareerMonthStat",
    "PlayerCareerGoldenBall",
    "PlayerCareerClubRecord",
    "PlayerCareerFriendLeague",
    "PlayerCareerFriendMember",
    "PlayerCareerWeekStat",
    "PlayerCareerWeeklyClaim",
    "AuctionLot",
    "AuctionBid",
    "AgentLicense",
    "UserNote",
    "BeachCup",
]
