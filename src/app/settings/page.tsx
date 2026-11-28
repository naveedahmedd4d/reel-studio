import { requireSession } from "../../auth/page";
import { SettingsView } from "./SettingsView";

export const metadata = { title: "Settings · Reel Studio" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await requireSession("/settings");
  return (
    <>
      <h1 className="title">Settings</h1>
      <p className="lede">Choose what runs by itself each day, and how many videos each run asks for. Your account is at the bottom.</p>
      <SettingsView />
    </>
  );
}
