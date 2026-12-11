/** The commentator of «Пляжный футбол»: a line now and then on what happened. Words only
 * (nothing in the match depends on them), so `Math.random` picks them. */
import { How, Kick } from "@/lib/beach/core";

const pick = (a: readonly string[]) => a[Math.floor(Math.random() * a.length)];

const GOAL = ["Мяч в сетке! Песок летит из-под ног!", "Гол! Пляж ревёт!", "Чисто сработано — и в ворота!", "Вратарь только руками развёл"];
const BICYCLE = ["Через себя! Вот он, настоящий пляжный футбол!", "Бисиклета! Трибуны на ногах!", "Акробатика над песком — и гол!"];
const SCISSORS = ["Ножницы в прыжке! Красота!", "Удар ножницами — прямо в угол!"];
const VOLLEY = ["С лёта! Мяч даже не коснулся песка!", "Подбросил и пробил — фирменный пляжный гол!", "Удар с воздуха, без шансов!"];
const HEADER = ["Головой! После навеса — в сетку!", "Выпрыгнул выше всех!"];
const FISH = ["Рыбкой! Полёт над песком!", "Нырнул за мячом — и забил!"];
const FREE = ["Штрафной без стенки — и гол!", "Со штрафного, прямо в угол!"];
const PENALTY = ["Пенальти реализован!", "Хладнокровно с точки!"];
const HEEL = ["Пяточкой! Какое нахальство!", "Пас пяткой, не глядя!"];
const RAINBOW = ["Радуга над головой! Публика в восторге", "Мяч перелетел соперника радугой!"];
const JUGGLE = ["Жонглирует! Мяч словно приклеен", "Набивает на месте — защитник в растерянности", "Мяч не касается песка!"];
const POST = ["Штанга! Чуть-чуть не хватило", "Каркас ворот гудит!"];
const SAVE = ["Вратарь творит чудеса!", "Какая реакция у кипера!", "Бросок вратаря — и мяч отбит"];
const FOUL = ["Фол! Сзади в ноги нельзя", "Свисток: нарушение", "Подкат в игрока — штрафной"];
const BREAK = ["Ничья! Всё решит овертайм", "Свисток — и ничья: впереди овертайм, гол решает всё"];

/** What the commentator says to a goal (the last kick into the net and how it was struck). */
export function onGoal(kind: Kick, how: number): string {
  if (how === How.Penalty) return pick(PENALTY);
  if (how === How.Free) return pick(FREE);
  if (how === How.Scissors) return pick(SCISSORS);
  if (kind === Kick.Bicycle) return pick(BICYCLE);
  if (how === How.Fish) return pick(FISH);
  if (kind === Kick.Volley) return pick(VOLLEY);
  if (kind === Kick.Header) return pick(HEADER);
  return pick(GOAL);
}

export const onHeel = () => pick(HEEL);
export const onRainbow = () => pick(RAINBOW);
export const onJuggle = () => pick(JUGGLE);
export const onPost = () => pick(POST);
export const onSave = () => pick(SAVE);
export const onFoul = () => pick(FOUL);
export const onBreak = () => pick(BREAK);
