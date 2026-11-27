import Link from "next/link";
import { NewReelForm } from "./NewReelForm";

export default function NewReelPage() {
  return (
    <>
      <p className="crumb"><Link href="/">Reels</Link> / new</p>
      <h1 className="title">New reel</h1>
      <p className="lede">Upload the video you want to remake. We read its timing, then write you an original script.</p>
      <NewReelForm />
    </>
  );
}
