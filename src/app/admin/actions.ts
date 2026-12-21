"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { currentUser, isAdmin } from "@/auth";
import { db } from "@/lib/db";
import { users } from "@/lib/schema";

/** Turns an account off (they can't sign in or open boards) or back on. */
export async function setUserDisabled(id: string, off: boolean) {
  const me = await currentUser();
  if (!me || !isAdmin(me.email)) throw new Error("Admins only.");
  if (id === me.id) throw new Error("You can't turn off your own account.");
  await db().update(users).set({ disabled: off || null }).where(eq(users.id, id));
  revalidatePath("/admin");
}
