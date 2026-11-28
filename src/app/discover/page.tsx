import { requireSession } from "../../auth/page";
import { Discover } from "./Discover";

export const metadata = { title: "Discover · Reel Studio" };

export default async function DiscoverPage() {
  await requireSession("/discover");
  return (
    <>
      <h1 className="title">Discover</h1>
      <p className="lede">Find videos worth remaking. Pick one and it becomes a reel: the app keeps only its timing as a blueprint.</p>
      <Discover />
    </>
  );
}
