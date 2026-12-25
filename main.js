import { createClient } from "./vendor/supabase.js";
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
    if (window.top !== window.self) throw new Error("Open this authorization page in its own browser tab.");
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
        .select("updated_at,consent_version").maybeSingle();
    if (healthError) throw new Error("Health connection setup is unavailable. Please retry shortly.");
    const healthEnabled = health?.consent_version === 2;
    element("permissions").textContent = "Choose exactly what this assistant may access. HealthKit data, report images, bank messages, account numbers, and transaction notes are excluded. Your selected data is shared through Supabase with this assistant.";
    element("status").textContent = "Review this connection before allowing access.";
    element("consent").hidden = false;
    element("client-name").textContent = details.client.name;
    element("account").textContent = userData.user.email ?? "Your Jarvis account";
    element("scopes").textContent = details.scope || "Account identity";
    element("redirect").textContent = details.redirect_uri;
    element("sharing-status").textContent = snapshot || healthEnabled
        ? "Only modules enabled in Jarvis can be selected below."
        : "First enable sharing or review health consent in Jarvis → Settings → AI Connections, then reload.";
    element("finance-read").disabled = !snapshot;
    element("health-read").disabled = !healthEnabled;
    element("history-read").disabled = !healthEnabled;
    const selected = () => ({
        p_client_id: details.client.id, p_client_name: details.client.name.slice(0, 160),
        p_finance_read: element("finance-read").checked,
        p_health_read: element("health-read").checked,
        p_health_write: element("health-write").checked,
        p_history_read: element("history-read").checked,
        p_consent_version: 2,
    });
    const updateSelection = () => {
        element("health-write").disabled = !healthEnabled || !element("health-read").checked;
        if (element("health-write").disabled) element("health-write").checked = false;
        const value = selected();
        element("approve").disabled = !(value.p_finance_read || value.p_health_read || value.p_health_write || value.p_history_read);
    };
    for (const id of ["finance-read", "health-read", "health-write", "history-read"]) element(id).onchange = updateSelection;
    updateSelection();
    for (const decision of ["approve", "deny"]) {
        element(decision).onclick = async () => {
            element("approve").disabled = true;
            element("deny").disabled = true;
            let permissionSaved = false;
            try {
                if (decision === "approve") {
                    const { error } = await supabase.rpc("mcp_set_client_grant", selected());
                    if (error) throw new Error(error.message);
                    permissionSaved = true;
                }
                const { data, error } = decision === "approve"
                    ? await supabase.auth.oauth.approveAuthorization(authorizationID, { skipBrowserRedirect: true })
                    : await supabase.auth.oauth.denyAuthorization(authorizationID, { skipBrowserRedirect: true });
                if (error) throw error;
                if (!data?.redirect_url) throw new Error("No redirect was returned. Restart the connection.");
                safeRedirect(data.redirect_url);
            } catch (error) {
                if (permissionSaved) await supabase.rpc("mcp_revoke_client", { p_client_id: details.client.id });
                showError(error);
                updateSelection();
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
