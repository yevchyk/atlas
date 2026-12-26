import type { Roster } from "../battle3d/data";
import { Icon } from "../battle3d/icons";
import { buildingOf } from "../battle3d/portraits";

/** The painting of a house. Until there is one, the face of whoever lives in it, with a roof in the corner. */
export function Facade({ house, face, known }: { house: string; face: string | null; known: Roster }) {
  const painted = buildingOf(house);
  if (painted) return <img src={painted} alt="" loading="lazy" />;
  const lives = face && known.portraits[face];
  if (!lives) return <Icon name="house" size={34} />;
  return (
    <>
      <img src={lives} alt="" loading="lazy" />
      <span className="yl-roof">
        <Icon name="house" size={15} />
      </span>
    </>
  );
}
