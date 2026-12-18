/** The commentator: a line now and then on what happened, in the voice of who did it. Words
 * only (nothing in the match depends on them), so `Math.random` picks them. */
import { BREED_NINJA, BREED_HIPPO, BREED_BEAR, BREED_BEE, BREED_BLONDE, BREED_GIRL, BREED_MAN, BREED_PARA, BREED_PENALDO, BREED_PIG, BREED_SHARK, BREED_WOLF, How, Kick } from "@/lib/pigball/core";

const pick = (a: readonly string[]) => a[Math.floor(Math.random() * a.length)];

/** A goal, by who scored it (`BREED_*`). */
const GOAL: Record<number, readonly string[]> = {
  [BREED_PIG]: ["Пятачок пробил — трибуны хрюкнули от восторга!", "Напор, как у тарана!", "Хрю-хрю, и мяч в сетке!"],
  [BREED_MAN]: ["Классика футбола!", "Учебник по ударам, страница первая", "Чисто, по-футбольному!"],
  [BREED_WOLF]: ["Волк вышел на охоту — и добыл гол!", "Ау-у-у! Стадион воет", "Зубами вырвал этот мяч!"],
  [BREED_SHARK]: ["Акула почуяла кровь у ворот!", "Зубастый удар!", "Из глубины — прямо в сетку!"],
  [BREED_BEE]: ["Ужалила так ужалила!", "Жжж — и мяч в сетке!", "Мёд, а не гол!"],
  [BREED_GIRL]: ["Лючия снова разбивает сердца вратарям!", "Изящно, как танец", "Красота спасёт мир — и этот матч!"],
  [BREED_PENALDO]: ["СИУУУУ!", "Пеналду снова делает это!", "Кто-нибудь, остановите Пеналду!"],
  [BREED_BLONDE]: ["Блондинка, а соображает быстрее всех!", "Молниеносно и красиво!", "Вратарь даже моргнуть не успел!"],
  [BREED_PARA]: ["Десант высадился в штрафной!", "Честь имею! Гол!", "Никто, кроме нас!"],
  [BREED_HIPPO]: ["Соперники ещё кашляют, а мяч уже в сетке!", "Химическая атака сработала!", "Бегемот расчистил себе дорогу!"],
  [BREED_NINJA]: ["Вратаря выдернули из ворот — и мяч в сетке!", "Цепь сработала безотказно!", "Ниндзя пришёл из тени и забил!"],
  [BREED_BEAR]: ["Вратарь ещё под холодильником, а мяч уже в сетке!", "Холодно, но голово!", "Мишка навёл порядок!"],
};

const BICYCLE = ["Через себя! Это в учебники!", "Ножницы! Публика встаёт!", "Акробат! Цирк уехал, а он остался!"];
const FISH = ["Рыбкой! Полёт над газоном!", "Нырнул за мячом — и забил!"];
const SUPER = ["Суперудар! Вратарь не при делах", "Этот мяч летел с огоньком!"];
const HEEL = ["Пяточкой! Какое нахальство!", "Пас пяткой, не глядя!", "Пятка, достойная оваций"];
const RAINBOW = ["Радуга над головой! Публика в восторге", "Мяч перелетел соперника радугой!"];
const BARGE = ["Плечом — и соперник на газоне!", "Как скала! Не сдвинуть", "Корпусом отодвинул, мяч при нём"];
const POST = ["Штанга! Чуть-чуть не хватило", "Каркас ворот гудит!"];
const SAVE = ["Вратарь творит чудеса!", "Какая реакция у кипера!"];

/** What the commentator says to a goal (scorer's breed, the last kick into the net). */
export function onGoal(breed: number, kind: Kick, sup: boolean, how: number): string {
  if (kind === Kick.Bicycle) return pick(BICYCLE);
  if (how === How.Fish) return pick(FISH);
  if (sup && Math.random() < 0.4) return pick(SUPER);
  return pick(GOAL[breed] ?? GOAL[BREED_MAN]);
}

export const onHeel = () => pick(HEEL);
export const onRainbow = () => pick(RAINBOW);
export const onBarge = () => pick(BARGE);
const FRIDGE = ["С неба упал холодильник! Вратарь под ним!", "Доставка бытовой техники прямо на вратаря!", "Ворота пустые — холодильник сделал своё дело!"];
export const onFridge = () => pick(FRIDGE);
const CHAIN = ["Цепь! Его тянут через полполя!", "Звенит цепь — и он уже у ниндзя!", "Вот это аркан! Стоит, не понимает, где он!"];
export const onChain = () => pick(CHAIN);
const GAS = ["Бегемот пустил газ! Все вокруг задыхаются!", "Вот это аромат! Соперники разбегаются!", "Газовая атака! Дышать нечем!"];
export const onGas = () => pick(GAS);
export const onPost = () => pick(POST);
export const onSave = () => pick(SAVE);
