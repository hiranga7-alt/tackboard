import { redirect } from "next/navigation";
import { currentUser, isAdmin } from "@/auth";
import { WebHome } from "./WebHome";

export const dynamic = "force-dynamic";
export const metadata = { title: "Home" };

export default async function BoardsPage() {
  const user = await currentUser();
  if (!user) redirect("/?callbackUrl=/boards");
  return <WebHome user={{ name: user.name, email: user.email, image: user.image }} admin={isAdmin(user.email)} />;
}
