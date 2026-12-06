import { useNavigate } from "react-router-dom";

import ArcadeGame from "@/components/arcade/ArcadeGame";

/** Dev only: the «Аркада 3 на 3» prototype against the local engine, no
 * server, no rewards. */
export default function ArcadeLabPage() {
  const navigate = useNavigate();
  return <ArcadeGame onExit={() => navigate("/play")} />;
}
