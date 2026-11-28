import Link from "next/link";
import { requireSession } from "../../auth/page";
import { NewReelForm } from "./NewReelForm";

export default async function NewReelPage() {
  await requireSession("/new");
  return (
    <>
      <p className="crumb"><Link href="/reels">Reels</Link> / new</p>
      <h1 className="title">New reel</h1>
      <p className="lede">Upload the video you want to remake. We read its timing, then write you an original script.</p>
      <NewReelForm />
    </>
  );
}
