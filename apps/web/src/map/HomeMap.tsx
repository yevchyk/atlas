import type { LatLng } from "@atlas/shared";
import { useEffect, useState } from "react";
import { getPosition, type PlayerPosition, subscribePosition } from "../location/store";
import { GameMap } from "./GameMap";

const kyiv: LatLng = { lat: 50.4501, lng: 30.5234 };

/** The main game map, centred on the player once their position is known. */
export function HomeMap() {
  const [position, setPosition] = useState<PlayerPosition | null>(getPosition());
  useEffect(() => subscribePosition(setPosition), []);
  return <GameMap center={position ?? kyiv} player={position} height="70vh" />;
}
