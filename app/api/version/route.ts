import { APPLICATION_VERSION, APPLICATION_RELEASE_TYPE } from "../../../lib/content/versions";
import { BUILD_ID } from "../../../lib/build";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { buildId: BUILD_ID, version: APPLICATION_VERSION, type: APPLICATION_RELEASE_TYPE },
    {
      headers: {
        "cache-control": "no-store, no-cache, must-revalidate",
      },
    },
  );
}
