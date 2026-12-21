import { supabase } from "@/lib/supabase";
import { handler, paramId } from "@/lib/http";
import { photoResponse } from "@/lib/thumbnail-server";

export const runtime = "nodejs";

export const GET = handler(async (req, ctx) => photoResponse(supabase(), req, [await paramId(ctx)]));
