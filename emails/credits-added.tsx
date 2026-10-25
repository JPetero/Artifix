import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Preview,
  Section,
  Text,
} from "@react-email/components"

import { BRAND_ACCENT } from "@/lib/brand"

/**
 * The "Credits added" receipt (brief §8), sent after a top-up pack is
 * granted, next to Paddle's own payment receipt: the pack, the credits it
 * added, the new balance, and a cerulean button to the account page.
 */

export type CreditsAddedEmailProps = {
  brandName: string
  packName: string
  /** Credits the pack added. */
  credits: number
  /** The account's total balance after the grant. */
  balance: number
  /** Absolute URL of /account. */
  accountUrl: string
  /** The support mailbox (SUPPORT_EMAIL). */
  supportEmail?: string
}

const COLORS = {
  background: "#0b0c0e",
  card: "#131416",
  border: "#26282c",
  text: "#f2f3f5",
  muted: "#9ea3aa",
  primary: BRAND_ACCENT,
  onPrimary: "#04161c",
} as const

const FONT =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, Helvetica, Arial, sans-serif'

const NUMBER = new Intl.NumberFormat("en-US")

function Row({ label, value }: { label: string; value: string }) {
  return (
    <Text
      style={{
        margin: "0 0 8px",
        fontSize: 15,
        lineHeight: "22px",
        color: COLORS.text,
      }}
    >
      <span style={{ color: COLORS.muted }}>{label}: </span>
      <strong>{value}</strong>
    </Text>
  )
}

export function CreditsAddedEmail({
  brandName,
  packName,
  credits,
  balance,
  accountUrl,
  supportEmail = "support@artifixstudio.com",
}: CreditsAddedEmailProps) {
  const added = `${NUMBER.format(credits)} credits`
  return (
    <Html lang="en">
      <Head>
        <meta name="color-scheme" content="dark" />
        <meta name="supported-color-schemes" content="dark" />
      </Head>
      <Preview>{`${added} added to your ${brandName} account`}</Preview>
      <Body
        style={{
          margin: 0,
          padding: "32px 0",
          backgroundColor: COLORS.background,
          fontFamily: FONT,
          color: COLORS.text,
        }}
      >
        <Container
          style={{
            maxWidth: 480,
            margin: "0 auto",
            padding: "40px 32px",
            backgroundColor: COLORS.card,
            border: `1px solid ${COLORS.border}`,
            borderRadius: 16,
          }}
        >
          <Text
            style={{
              margin: "0 0 24px",
              fontSize: 18,
              fontWeight: 700,
              letterSpacing: "-0.01em",
              color: COLORS.text,
            }}
          >
            {brandName}
          </Text>
          <Heading
            as="h1"
            style={{
              margin: "0 0 12px",
              fontSize: 24,
              lineHeight: "32px",
              fontWeight: 700,
              color: COLORS.text,
            }}
          >
            Credits added
          </Heading>
          <Text
            style={{
              margin: "0 0 24px",
              fontSize: 15,
              lineHeight: "24px",
              color: COLORS.muted,
            }}
          >
            {`Thanks for your purchase. Your credits are ready to use, and pack credits never expire.`}
          </Text>
          <Section style={{ margin: "0 0 24px" }}>
            <Row label="Pack" value={packName} />
            <Row label="Credits added" value={NUMBER.format(credits)} />
            <Row
              label="New balance"
              value={`${NUMBER.format(balance)} credits`}
            />
          </Section>
          <Section style={{ margin: "0 0 28px" }}>
            <Button
              href={accountUrl}
              style={{
                display: "block",
                width: "100%",
                boxSizing: "border-box",
                padding: "16px 24px",
                backgroundColor: COLORS.primary,
                color: COLORS.onPrimary,
                borderRadius: 12,
                fontSize: 17,
                fontWeight: 700,
                textAlign: "center",
                textDecoration: "none",
              }}
            >
              View your account
            </Button>
          </Section>
          <Hr style={{ borderColor: COLORS.border, margin: "0 0 20px" }} />
          <Text
            style={{
              margin: 0,
              fontSize: 13,
              lineHeight: "20px",
              color: COLORS.muted,
            }}
          >
            {`Paddle, our reseller, sends the payment receipt separately. Failed or blocked generations give their credits back automatically.`}
          </Text>
          <Text
            style={{
              margin: "12px 0 0",
              fontSize: 13,
              lineHeight: "20px",
              color: COLORS.muted,
            }}
          >
            {`Need help? Write to ${supportEmail}.`}
          </Text>
        </Container>
      </Body>
    </Html>
  )
}

export default CreditsAddedEmail
