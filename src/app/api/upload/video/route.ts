import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { currentUser } from "@/auth";
import { canEdit, getAccess } from "@/lib/access";

/**
 * Issues short-lived tokens so the browser can upload Talktrack recordings straight to Vercel Blob
 * (they're too large to pass through a serverless function).
 */
export async function POST(req: Request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return new Response("Talktrack recordings need Vercel Blob storage. Add a Blob store to this project.", { status: 501 });
  const body = (await req.json()) as HandleUploadBody;
  try {
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (_pathname, clientPayload) => {
        const user = await currentUser();
        if (!user) throw new Error("Sign in first");
        const { role } = await getAccess(clientPayload ?? "", user);
        if (!canEdit(role)) throw new Error("You can't add to this board");
        return { allowedContentTypes: ["video/webm", "video/mp4"], maximumSizeInBytes: 500 * 1024 * 1024, addRandomSuffix: true };
      },
    });
    return Response.json(result);
  } catch (e) {
    return new Response((e as Error).message || "Upload refused", { status: 400 });
  }
}
