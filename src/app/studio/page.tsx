import { requireSession } from "../../auth/page";
import { Studio } from "./Studio";

export const metadata = { title: "My Studio · Reel Studio" };

export default async function StudioPage() {
  await requireSession("/studio");
  return (
    <>
      <h1 className="title">My Studio</h1>
      <p className="lede">Your picks. Remake a video as a reel, or save its voice, read it into a script and turn that into a reel.</p>
      <Studio />
    </>
  );
}
