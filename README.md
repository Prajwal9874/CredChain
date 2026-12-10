# CredChain

CredChain records academic credentials on an EVM chain. Its public verifier reads the registry without a login. A student can download a private proof and share it with an evaluator, who can verify it without an account.

## Run on this laptop

Double-click **Start CredChain.cmd**, wait for “CredChain ready”, and open **http://127.0.0.1:4387**. Keep the terminal open while using the app. Ctrl+C stops it. From a terminal, use Node.js 24, run `npm install` once and then `npm start`. The local workspace includes installed dependencies.

Local mode starts a persistent Ganache EVM, deploys both Solidity contracts, and creates four demonstration wallets. It stores private details in SQLite under `data/`. The local account chooser is for a single-person demonstration. Keep it on loopback. The generated demo keys are for the local chain only.

1. Select **Verify a sample credential** to view provenance without signing in.
2. Open **Workspace → Student → My portfolio** and download the sample proof. Sign out, choose **Proof file** in the verifier and upload the JSON. Altering its title breaks the match.
3. Open **Workspace → Applicant → My portfolio**. Submit a student application and copy its wallet address.
4. Sign out, choose **Administrator**, open **Review applications**, check the submitted evidence and approve enrollment.
5. As **Issuer**, open **Issue credential**, paste the approved wallet, and issue a record. The student can download and share its proof. To demonstrate issuer onboarding, use the applicant's first application for issuer eligibility instead.
6. An administrator can deactivate enrollment or revoke issuer access. Existing credentials retain their original issuer and timestamp.

## Shardeum and Supabase

Use a dedicated Supabase project and a dedicated testnet wallet. The server checks confirmed email, a short-lived single-use wallet signature, and on-chain permissions. Administrators review the supplied evidence against institutional records before approving an applicant.

1. Apply `supabase/schema.sql` in the Supabase SQL Editor. Enable email authentication and signups. In the **Magic Link** and **Confirm signup** email templates, include `{{ .Token }}` to deliver the one-time code used by the interface. Configure email delivery for your intended users.
2. Copy `.env.example` to `.env`. Fill in the project URL, anon/publishable key, server-only service role key, and leave INSTITUTION_DOMAINS empty to accept every confirmed email domain. Set a comma-separated list later to restrict sign-in.
3. Fund your dedicated MetaMask wallet with test SHM. Run `npm run deploy:wallet` and open http://127.0.0.1:4395 in the browser containing MetaMask. Select Shardeum testnet (8119) and approve the two deployments. The setup page saves the verified contract addresses and links to the explorer transactions. The MetaMask flow keeps the private key in your wallet.
4. Submit `verification-input.json` to the Shardeum testnet explorer’s Solidity standard JSON source-verification workflow for each address. Choose compiler 0.8.30, optimizer enabled with 200 runs, Paris EVM. StudentRegistry has no constructor arguments. CredentialRegistry takes the StudentRegistry address as an ABI-encoded address. Deployment and explorer verification are separate steps.
5. Run `npm start`. Sign in with the administrator’s verified email and connect the deployment wallet in an EVM browser wallet. Students and issuers sign in with their own email and wallet, then apply through the workspace. Testnet writes require SHM and a wallet transaction confirmation.
6. For shared access, place the loopback server behind an HTTPS reverse proxy, preserve the external Host header, and set `APP_ORIGIN` to that exact HTTPS origin. Run only Shardeum mode for shared access. Allow the public URL in the Supabase project authentication settings.

Official network configuration and faucet guidance: https://docs.shardeum.org/docs/developer/testnet-quickstart

## Verification and privacy

The immutable on-chain record binds the salted credential digest to the student, issuer and block timestamp. The Solidity registry enforces enrollment and OpenZeppelin ISSUER_ROLE. Public wallet lookup returns paginated provenance. Identity fields and descriptions stay off-chain. The server allows private proof retrieval by authenticated holders and issuing wallets. The verifier recomputes the Keccak-256 digest and checks both addresses, the chain ID and registry address. Sharing a proof discloses its private fields to its recipient. Wallet addresses, issuance relationships and timestamps are public.

`public/proof.js` defines the versioned canonical UTF-8 JSON array and field order for independent verification. Use the ABI and deployment addresses from `/api/config` with a trusted RPC to read `records(digest)`, `count(student)` and `at(student,index)`. Issuance saves the private proof before broadcasting. Unconfirmed drafts never verify as credentials. After an uncertain wallet confirmation, retry the same form in the same tab to reconcile its digest before sending again.

## Tests

Run `npm test` for local-EVM checks covering enrollment, issuer roles, tampering, duplicate issuance, privilege revocation and preserved historical records. A separate temporary local chain is used. Local timings and fees do not establish public testnet performance.



## Website and installed app



Open CredChain.exe from this folder to use the Windows app window. The launcher starts the local Node server if needed and opens Edge or Chrome in app mode. Keep the executable beside server.mjs and node_modules. The app and website share their registry and records. Closing the app window leaves the server available to the website. The desktop source and icon are in desktop/.



Use **Install app** in a supported browser to install the PWA. Offline navigation displays a reconnect screen. Reading authoritative records and writing transactions require a running registry. Installation on another device requires an accessible HTTPS deployment.



**Batch check** accepts up to 50 credential IDs and exports issuer, student, timestamp and lookup status to CSV. **Copy verification link** shares only the public record ID. A loopback link works on the laptop hosting that registry. After matching a private proof, **View certificate** opens a printable copy with the credential ID and issuing wallet. Keep the JSON proof for independent detail verification.


## Student transcripts

In My portfolio, choose Build transcript. Select up to 50 matched credentials and use Print transcript or Download proof bundle. The bundle contains each selected credential?s private details. Evaluators can open Verify credentials, choose Proof file, and upload the bundle. The verifier checks every digest, issuer, wallet, registry and chain before reporting a verified transcript.



## Public hosting and Google sign-in

For Google OAuth, enable Google in Supabase Authentication and set the OAuth client ID and secret in the Supabase dashboard. Register the Supabase Auth callback URL with Google. In Supabase's redirect allowlist add the CredChain public origin followed by `/?oauth=google`. Set `SUPABASE_GOOGLE_OAUTH=true` on the CredChain server. Institutional email codes also work when email sign-in is configured.

After Supabase confirms the email and the user signs the challenge in MetaMask, CredChain stores the Supabase user ID, verified email and wallet address in the private wallet-link table. Subsequent logins must use the same account and wallet. OAuth tokens are used to confirm identity during sign-in. CredChain does not store them in its database. The chain controls administrator and issuer permissions.

The Dockerfile serves the app and API together. Set STUDENT_REGISTRY_ADDRESS and CREDENTIAL_REGISTRY_ADDRESS to the deployed Shardeum addresses, and configure APP_ORIGIN to the public HTTPS origin. On Render the app reads the default HTTPS URL automatically. Supply the Supabase credentials as server environment variables. The host terminates HTTPS and forwards the original public Host header. Run one instance because wallet challenges and app sessions are held in memory. Keep deployment keys out of the hosting environment.

## Deploy CredChain to Render

1. Deploy the contracts through MetaMask and apply supabase/schema.sql to your Supabase project. Keep the two public contract addresses from deployment.shardeum.json.
2. Put the application source in a Git repository connected to Render. The Clean Render source bundle contains the Dockerfile, Blueprint, app, and schema. It excludes local records and secrets.
3. In Render, create a Blueprint from the repository. The Blueprint provisions a free Docker web service. Supply the three Supabase variables and the two public contract addresses in the Render dashboard when prompted. Leave INSTITUTION_DOMAINS unset to accept any confirmed email.
4. Configure email delivery in Supabase. To use Google with MetaMask, enable the Google provider, allow the Render service URL followed by /?oauth=google in Supabase Authentication, and set SUPABASE_GOOGLE_OAUTH=true in Render.
5. After the service is live, check /healthz, sign in with a verified email and the administrator wallet, and verify a test credential through the public explorer links.

For a hosted read-only preview with sample data, set CREDCHAIN_MODE=preview in Render. Demo sign-in and transaction routes are disabled. The sample registry is reset when Render discards its instance filesystem. Set CREDCHAIN_MODE=shardeum and provide the live configuration to enable sign-in, issuance, and Shardeum explorer links.
