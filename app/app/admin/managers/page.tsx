import { redirect } from "next/navigation";

/** Managers now lives in People, as its Managers tab. */
export default function Page() {
  redirect("/app/admin/people?tab=managers");
}
