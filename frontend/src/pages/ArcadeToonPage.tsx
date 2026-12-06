import { useNavigate } from "react-router-dom";

import ToonArcade from "@/components/arcadeToon/ToonArcade";

/** Dev only: «Мульт-аркада», the cartoon twin of «Аркада 3 на 3», against the
 * local engine, no server, no rewards. */
export default function ArcadeToonPage() {
  const navigate = useNavigate();
  return <ToonArcade onExit={() => navigate("/play")} />;
}
