import { Inbox } from "./Inbox";

export const metadata = { title: "Needs you · Reel Studio" };

export default function InboxPage() {
  return (
    <>
      <h1 className="title">Needs you</h1>
      <p className="lede">The extension stops here instead of guessing. It never solves checks or signs in for you.</p>
      <Inbox />
    </>
  );
}
