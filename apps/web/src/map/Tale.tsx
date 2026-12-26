import { useEffect, useState } from "react";
import type { Landmark } from "./landmarks";
import { type Story, storyOf } from "./story";
import "./tale.css";

/**
 * What people have written about a sight: when it was built, whose it is. The phone asks Wikipedia by itself, only
 * for a seal somebody has touched.
 */
export function Tale({
  place,
  quiet = false,
}: {
  place: Landmark /** Nothing is said until there is a story. */;
  quiet?: boolean;
}) {
  const [story, setStory] = useState<Story | "asking" | "far" | null>("asking");
  // biome-ignore lint/correctness/useExhaustiveDependencies: a sight is its id
  useEffect(() => {
    let gone = false;
    setStory("asking");
    storyOf(place).then(
      (found) => gone || setStory(found),
      () => gone || setStory("far"),
    );
    return () => {
      gone = true;
    };
  }, [place.id]);
  if (quiet && (story === null || typeof story === "string")) return null;
  if (story === null) return <p className="tale wait">Книга міста про це ще мовчить.</p>;
  if (story === "asking") return <p className="tale wait">Гортаю книгу міста…</p>;
  if (story === "far") return <p className="tale wait">Книга міста зараз не відкривається.</p>;
  return (
    <p className="tale">
      {story.text}{" "}
      <a href={story.url} target="_blank" rel="noreferrer">
        Вікіпедія
      </a>
    </p>
  );
}
