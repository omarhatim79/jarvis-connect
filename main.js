import { createClient } from "https://esm.sh/@supabase/supabase-js@2.121.0";
import { supabaseURL, supabasePublishableKey } from "./config.js";

const element = (id) => document.getElementById(id);
const showError = (error) => {
    element("error").textContent = error instanceof Error ? error.message : "Unable to connect. Please retry from your assistant.";
};
const safeRedirect = (value) => {
    const url = new URL(value);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
        throw new Error("The authorization server returned an unsupported redirect address.");
    }
    window.location.assign(url.href);
};

async function setup() {
    if (!supabaseURL || !supabasePublishableKey) {
        throw new Error("Jarvis connection setup is not deployed yet. Configure the public Supabase URL and publishable key first.");
    }
    const authorizationID = new URL(location.href).searchParams.get("authorization_id");
    if (!authorizationID) throw new Error("Start this connection from ChatGPT or Claude to receive an authorization request.");
    const supabase = createClient(supabaseURL, supabasePublishableKey, {
        auth: { flowType: "pkce", detectSessionInUrl: true },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
        element("status").textContent = "Sign in with the Apple account you use in Jarvis.";
        element("sign-in").hidden = false;
        element("sign-in").onclick = async () => {
            element("sign-in").disabled = true;
            const callback = new URL("oauth/consent/", import.meta.url);
            callback.searchParams.set("authorization_id", authorizationID);
            const { error } = await supabase.auth.signInWithOAuth({
                provider: "apple", options: { redirectTo: callback.href },
            });
            if (error) { showError(error); element("sign-in").disabled = false; }
        };
        return;
    }
    const { data: details, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationID);
    if (error || !details) throw error ?? new Error("This authorization request has expired.");
    if (!("authorization_id" in details)) { safeRedirect(details.redirect_url); return; }

    const { data: snapshot, error: snapshotError } = await supabase.from("jarvis_mcp_snapshots")
        .select("updated_at").maybeSingle();
    if (snapshotError) throw new Error("The Jarvis sharing backend is unavailable. Please try again after it has been deployed.");
    const { data: health, error: healthError } = await supabase.from("jarvis_mcp_health_access")
        .select("updated_at").maybeSingle();
    if (healthError) throw new Error("Health connection setup is unavailable. Please retry shortly.");
    const enabled = Boolean(snapshot || health);
    element("permissions").textContent = [
        snapshot ? "Read your finance snapshot: balances, category budgets, and latest 1,000 transactions." : "Finance sharing is off.",
        health ? "Read meal plans, ingredient notes, workout routines, schedule, and shopping list. Create meal plans, meals, workouts, and groceries. Requests are saved when Jarvis is open on your receiving phone. Read all saved InBody measurements, workout sessions and sets, current or legacy logs, and personal bests. HealthKit records and report images are excluded." : "Health access is off.",
        "Permissions follow the modules you enable in Jarvis. You can disconnect each module in Settings."
    ].join(" ");
    element("status").textContent = "Review this connection before allowing access.";
    element("consent").hidden = false;
    element("client-name").textContent = details.client.name;
    element("account").textContent = userData.user.email ?? "Your Jarvis account";
    element("scopes").textContent = details.scope || "Enabled Jarvis modules";
    element("redirect").textContent = details.redirect_uri;
    element("sharing-status").textContent = enabled
        ? "Your enabled modules are ready to connect."
        : "First enable sharing in Jarvis → Settings → AI Connections, then reload this page.";
    element("approve").disabled = !enabled;
    for (const decision of ["approve", "deny"]) {
        element(decision).onclick = async () => {
            element("approve").disabled = true;
            element("deny").disabled = true;
            try {
                const { data, error } = decision === "approve"
                    ? await supabase.auth.oauth.approveAuthorization(authorizationID, { skipBrowserRedirect: true })
                    : await supabase.auth.oauth.denyAuthorization(authorizationID, { skipBrowserRedirect: true });
                if (error) throw error;
                if (!data?.redirect_url) throw new Error("No redirect was returned. Restart the connection.");
                safeRedirect(data.redirect_url);
            } catch (error) {
                showError(error);
                element("approve").disabled = !enabled;
                element("deny").disabled = false;
            }
        };
    }
    element("sign-out").onclick = async () => {
        const { error } = await supabase.auth.signOut({ scope: "local" });
        if (error) { showError(error); return; }
        location.reload();
    };
}

setup().catch((error) => { element("status").textContent = "Connection unavailable"; showError(error); });
