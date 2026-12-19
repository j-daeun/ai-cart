import type { Metadata } from "next";
import WaitingRoomClient from "@/components/waiting-room/WaitingRoomClient";

export const metadata: Metadata = {
  title: "대기 중 | AI Cart",
};

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function getStr(v: string | string[] | undefined): string {
  if (!v) return "";
  return Array.isArray(v) ? (v[0] ?? "") : v;
}

/** Server Component wrapper — /waiting-room?returnTo=<url> */
export default async function WaitingRoomPage({ searchParams }: Props) {
  const params = await searchParams;
  const returnTo = decodeURIComponent(getStr(params["returnTo"]) || "/checkout");

  return <WaitingRoomClient returnTo={returnTo} />;
}
