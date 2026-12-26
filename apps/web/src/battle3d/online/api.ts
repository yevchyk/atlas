import type {
  CastlePreview,
  DuelPreview,
  FieldBattleReply,
  FieldBattleSummary,
  FieldBegin,
  FieldOrder,
  FieldStageReply,
  FieldStart,
  FortPlan,
  FortView,
  GuardPreview,
  HomeField,
  LairAttack,
  LairPreview,
  NightPlan,
  NightReplay,
  NightView,
  SiegeAttack,
} from "@atlas/battle/field";
import type {
  Army,
  ArmyView,
  FieldMap,
  Guard,
  NoteView,
  Places,
  PlayerNation,
  SlotSquad,
  WalletChanges,
  WildView,
  WonderGift,
  WondersView,
} from "@atlas/shared";
import { api } from "../../api";
import type { OwnFighter } from "../data";

const post = <T>(path: string, body: unknown = {}) => api<T>(path, { method: "POST", body });
type Battle = { battle: FieldBattleReply };
type Taken = { taken: Army; army: ArmyView };
/** Somebody has stood guard: who was there, who is now, and so many times more today. */
export type Stood = { before: Guard | null; after: Guard | null; wallet: WalletChanges; left: number };
type Stored = { fighters: Array<{ fighter: OwnFighter; retired: boolean }> };

/** Everything the big battles ask the server about. */
export const server = {
  army: () => api<ArmyView>("/army"),
  chooseNation: (nation: PlayerNation) => api<ArmyView>("/army/nation", { method: "PUT", body: { nation } }),
  raise: (id: string, level: number) => post<ArmyView>(`/army/dwellings/${id}/raise`, { level }),
  take: (id: string) => post<Taken>(`/army/dwellings/${id}/take`),
  place: (id: string, stands: boolean, instead?: string) =>
    api<ArmyView>(`/army/dwellings/${id}/place`, { method: "PUT", body: { stands, ...(instead ? { instead } : {}) } }),
  blueprint: (troop: string) => post<{ dwelling: string; army: ArmyView }>("/army/blueprints", { troop }),
  wonders: () => api<WondersView>("/wonders"),
  visitWonder: (id: string) => post<WonderGift>(`/wonders/${id}`),
  places: (places: Places) => api<ArmyView>("/army/slots", { method: "PUT", body: { places } }),
  release: (squad: SlotSquad & { holder: string }) => post<ArmyView>("/army/slots/release", squad),
  breakUp: (id: string) => api<ArmyView>(`/army/bands/${id}`, { method: "DELETE" }),
  wild: () => api<WildView>("/army/wild"),
  meet: (cell: string) => post<Taken>("/army/wild", { cell }),

  fighters: async () => (await api<Stored>("/fighters")).fighters,
  saveFighter: async (fighter: OwnFighter) =>
    (await api<Stored>(`/admin/fighters/${fighter.recipe.id}`, { method: "PUT", body: fighter })).fighters,
  retireFighter: async (id: string) => (await api<Stored>(`/admin/fighters/${id}`, { method: "DELETE" })).fighters,

  battles: async () => (await api<{ battles: FieldBattleSummary[] }>("/field/battles")).battles,
  start: async (start: FieldStart) => (await post<Battle>("/field/battles", start)).battle,
  battle: async (id: string, since: number) => (await api<Battle>(`/field/battles/${id}?since=${since}`)).battle,
  stage: (id: string) => api<FieldStageReply>(`/field/battles/${id}/stage`),
  home: async () => (await api<{ home: HomeField | null }>("/field/home")).home,
  street: async () => (await api<{ map: FieldMap }>("/field/first")).map,
  lesson: async () => (await post<{ loot: WalletChanges }>("/field/first")).loot,
  lair: async (id: string) => (await api<{ lair: LairPreview }>(`/field/lairs/${encodeURIComponent(id)}`)).lair,
  attackLair: async (id: string, attack: LairAttack) =>
    (await post<Battle>(`/field/lairs/${encodeURIComponent(id)}`, attack)).battle,
  castle: async (id: string) => (await api<{ castle: CastlePreview }>(`/field/castles/${id}`)).castle,
  besiege: async (id: string, attack: SiegeAttack) => (await post<Battle>(`/field/castles/${id}`, attack)).battle,
  duel: async (id: string) => (await api<{ duel: DuelPreview }>(`/field/castles/${id}/duel`)).duel,
  challenge: async (id: string, attack: LairAttack) => (await post<Battle>(`/field/castles/${id}/duel`, attack)).battle,
  guards: async () => (await api<{ guards: Array<{ sight: string; guard: Guard | null }> }>("/guards")).guards,
  sight: async (id: string) => (await api<{ sight: GuardPreview }>(`/guards/sight?id=${encodeURIComponent(id)}`)).sight,
  stand: (sight: string) => post<Stood>("/guards/stand", { sight }),
  changeGuard: async (sight: string, attack: LairAttack) =>
    (await post<Battle>("/guards/battle", { sight, ...attack })).battle,
  fort: async () => (await api<{ fort: FortView }>("/field/fort")).fort,
  saveFort: async (plan: FortPlan) =>
    (await api<{ fort: FortView }>("/field/fort", { method: "PUT", body: plan })).fort,
  repairFort: async () => (await post<{ fort: FortView }>("/field/fort/repair")).fort,
  night: async () => (await api<{ night: NightView }>("/field/night")).night,
  nightPlan: async () => (await api<{ plan: NightPlan }>("/field/night/plan")).plan,
  nightReplay: () => api<NightReplay>("/field/night/replay"),
  claimNight: async () => (await post<{ night: NightView }>("/field/night/claim")).night,
  begin: async (id: string, begin: FieldBegin) => (await post<Battle>(`/field/battles/${id}/begin`, begin)).battle,
  order: async (id: string, order: FieldOrder, since: number) =>
    (await post<Battle>(`/field/battles/${id}/orders?since=${since}`, { order })).battle,
  auto: async (id: string, on: boolean, since: number) =>
    (await post<Battle>(`/field/battles/${id}/auto?since=${since}`, { on })).battle,
  hurry: async (id: string, ticks: number, since: number) =>
    (await post<Battle>(`/field/battles/${id}/hurry?since=${since}`, { ticks })).battle,
  pause: async (id: string, on: boolean, since: number) =>
    (await post<Battle>(`/field/battles/${id}/pause?since=${since}`, { on })).battle,
  leave: async (id: string) => (await post<Battle>(`/field/battles/${id}/leave`)).battle,

  notes: async () => (await api<{ notes: NoteView[] }>("/notes")).notes,
  readNotes: async (last: number) => (await post<{ notes: NoteView[] }>("/notes/read", { last })).notes,
};
