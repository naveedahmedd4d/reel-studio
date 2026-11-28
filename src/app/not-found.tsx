import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <h1 className="title">Not found</h1>
      <p className="lede"><Link href="/reels">Back to reels</Link></p>
    </>
  );
}
