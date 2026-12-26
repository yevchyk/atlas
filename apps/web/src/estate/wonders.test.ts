import type { WondersView, WonderView } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { journey, sortWonders } from "./wonders";

const here = { lat: 48.43, lng: 22.69 };
const place = (id: string, more: Partial<WonderView>): WonderView => ({
  ...{ id, name: id, region: "", about: "", at: null, metres: 400, gives: "chort-mill", taken: false, task: null },
  ...more,
});
const view = (wonders: WonderView[], near: string[] = []): WondersView => ({ home: null, near, wonders });

describe("the list of places of power", () => {
  it("begins with what can be taken now and ends with what is taken", () => {
    const list = sortWonders(
      view([
        place("done", { taken: true, gives: null, at: here }),
        place("waits", {}),
        place("far", { at: { lat: 50, lng: 30 } }),
        place("nearer", { at: { lat: 49, lng: 24 } }),
        place("own", { task: { won: 3, need: 7 } }),
        place("under", { at: here }),
      ]),
      here,
    );
    expect(list.map((w) => w.id)).toEqual(["under", "own", "nearer", "far", "waits", "done"]);
    expect(list.filter((w) => w.ready).map((w) => w.id)).toEqual(["under"]);
  });

  it("gives the house near home when the lairs are won, and trusts the server where the phone is lost", () => {
    const [own] = sortWonders(view([place("own", { task: { won: 7, need: 7 } })]), here);
    expect(own?.ready).toBe(true);
    expect(sortWonders(view([place("a", { at: here })], ["a"]), null)[0]).toMatchObject({ ready: true, away: null });
    expect(sortWonders(view([place("a", { at: here })]), null)[0]?.ready).toBe(false);
  });

  it("measures a walk in metres and a journey in kilometres", () => {
    expect([journey(850), journey(4200), journey(147_300)]).toEqual(["850 м", "4,2 км", "147 км"]);
  });
});
