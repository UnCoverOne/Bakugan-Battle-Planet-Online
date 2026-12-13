import { getDatabase, getMusicBucket, requireAdministrator } from "../../../../lib/account-server";
import { assertSameOrigin, enforceD1RateLimit } from "../../../../lib/request-security";
import { serverErrorResponse, ValidationError } from "../../../../lib/server-errors";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireAdministrator(request);
    await enforceD1RateLimit(await getDatabase(), "patch-media:" + user.id, 30, 60000);
    const max = 5 * 1024 * 1024;
    if (Number(request.headers.get("content-length")) > max)
      throw new ValidationError("Maximum image size is 5 MB.");
    const bytes = new Uint8Array(await request.arrayBuffer());
    const matches = (...prefix: number[]) => prefix.every((v, i) => bytes[i] === v);
    const contentType = matches(137, 80, 78, 71, 13, 10, 26, 10)
      ? "image/png"
      : matches(255, 216, 255)
        ? "image/jpeg"
        : matches(82, 73, 70, 70) && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
          ? "image/webp"
          : null;
    if (!contentType || bytes.length > max || bytes.length < 24)
      throw new ValidationError("Choose a PNG, JPEG or WebP up to 5 MB.");
    const id = crypto.randomUUID();
    await (await getMusicBucket()).put("patch-media/" + id, bytes, { httpMetadata: { contentType } });
    return Response.json({ src: "/api/patch-media/" + id });
  } catch (error) {
    return serverErrorResponse(error, crypto.randomUUID(), "Image upload failed.", {
      route: "/api/admin/patch-media",
      method: "POST",
    });
  }
}
