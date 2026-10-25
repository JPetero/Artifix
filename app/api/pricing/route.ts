import { getPricingTable } from "@/lib/billing/pricing-table"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * GET /api/pricing: the pricing rules the Generate button prices with
 * (lib/billing/price.ts `priceFor`), plus the markup and the value of a
 * credit. Public, like the console price list they come from; the server
 * recomputes every price at submit and never trusts the browser's.
 */
export async function GET(): Promise<Response> {
  try {
    const rules = await getPricingTable()
    return Response.json(rules, {
      headers: { "Cache-Control": "public, max-age=60, s-maxage=60" },
    })
  } catch (caught) {
    console.error("[billing] pricing read failed", {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return Response.json(
      { error: "Prices are unavailable right now." },
      { status: 503 }
    )
  }
}
