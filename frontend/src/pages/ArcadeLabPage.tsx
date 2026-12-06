import { useNavigate } from "react-router-dom";

import ArcadeGame from "@/components/arcade/ArcadeGame";

/** «Аркада 4 на 4»: a keeper and three a side against the local engine. No
 * server yet, so no limits and no rewards: a match for the fun of it. */
export default function ArcadeLabPage() {
  const navigate = useNavigate();
  return <ArcadeGame onExit={() => navigate("/play")} />;
}
