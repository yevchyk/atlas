import { BattleHall } from "../battle3d/BattleHall";

/** Big battles on real city fields, played on this device by the same engine the server will use. */
export function FieldBattleModule({ first = false }: { first?: boolean }) {
  return (
    <BattleHall
      admin
      startWithFirst={first}
      onLeave={() => {
        window.location.hash = "#/lab";
      }}
    />
  );
}
