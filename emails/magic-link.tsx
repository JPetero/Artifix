import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components"

import { BRAND_ACCENT } from "@/lib/brand"

/**
 * The magic-link email (brief §5): a big cerulean "Sign in to Artifix" button
 * (decision 13.20; dark text, as on the Generate CTA, for contrast), a
 * fallback link, the expiry note and an ignore-if-not-you line. lib/email
 * renders it to HTML and to the plain-text version.
 */

export type MagicLinkEmailProps = {
  brandName: string
  /** The Auth.js callback URL that signs the user in. */
  url: string
  /** The site host, e.g. "artifixstudio.com". */
  host: string
  /** e.g. "24 hours"; matches the provider's maxAge. */
  expiresIn: string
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

export function MagicLinkEmail({
  brandName,
  url,
  host,
  expiresIn,
  supportEmail = "support@artifixstudio.com",
}: MagicLinkEmailProps) {
  return (
    <Html lang="en">
      <Head>
        <meta name="color-scheme" content="dark" />
        <meta name="supported-color-schemes" content="dark" />
      </Head>
      <Preview>{`Your sign-in link for ${brandName}`}</Preview>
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
            {`Sign in to ${brandName}`}
          </Heading>
          <Text
            style={{
              margin: "0 0 28px",
              fontSize: 15,
              lineHeight: "24px",
              color: COLORS.muted,
            }}
          >
            {`Click the button below to sign in to ${host}. No password needed.`}
          </Text>
          <Section style={{ margin: "0 0 28px" }}>
            <Button
              href={url}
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
              {`Sign in to ${brandName}`}
            </Button>
          </Section>
          <Text
            style={{
              margin: "0 0 8px",
              fontSize: 13,
              lineHeight: "20px",
              color: COLORS.muted,
            }}
          >
            Button not working? Copy and paste this link into your browser:
          </Text>
          <Text
            style={{
              margin: "0 0 24px",
              fontSize: 13,
              lineHeight: "20px",
              wordBreak: "break-all",
            }}
          >
            <Link href={url} style={{ color: COLORS.primary }}>
              {url}
            </Link>
          </Text>
          <Hr style={{ borderColor: COLORS.border, margin: "0 0 20px" }} />
          <Text
            style={{
              margin: "0 0 8px",
              fontSize: 13,
              lineHeight: "20px",
              color: COLORS.muted,
            }}
          >
            {`This link expires in ${expiresIn} and can be used once.`}
          </Text>
          <Text
            style={{
              margin: 0,
              fontSize: 13,
              lineHeight: "20px",
              color: COLORS.muted,
            }}
          >
            If you didn&apos;t request this email, you can safely ignore it.
            Nobody can sign in without this link.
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

export default MagicLinkEmail
