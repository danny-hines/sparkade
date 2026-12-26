package dev.sparkade.portal;

/** The web shell can request kiosk operations, never arbitrary authenticated URLs. */
final class CloudPolicy {
    static final String ORIGIN = "https://sparkade.dev";
    static final String LOCAL_ORIGIN = "https://appassets.androidplatform.net";
    static boolean gameId(String id) { return id != null && id.matches("g-[A-Za-z0-9_-]{1,100}"); }
    static boolean jobId(String id) { return id != null && id.matches("j-[A-Za-z0-9_-]{1,100}"); }
    /** A stored game file: a picture, or a V2 game's data about its pictures (JSON) or recorded music (WAV). */
    static boolean asset(String name) { return name != null && name.matches("[a-z0-9][a-z0-9-]{0,100}\\.(png|webp|json|wav)"); }
    /** The content type a stored game file is served with, from its extension alone. */
    static String assetMime(String name) {
        return name.endsWith(".json") ? "application/json" : name.endsWith(".wav") ? "audio/wav"
                : name.endsWith(".webp") ? "image/webp" : "image/png";
    }
    static boolean cloudRequest(String method, String path) {
        if (path == null) return false;
        if ("POST".equals(method)) return path.equals("/v1/jobs") || path.equals("/v1/sync")
                || path.equals("/v1/transcribe")
                || path.matches("/v1/jobs/j-[A-Za-z0-9_-]{1,100}/(retry|cancel)");
        // An estimate names the photo, the game type asked for and the types this build can play.
        String estimate = "(?:photo=[01]|archetype=[a-z]+|playable=[a-z][a-z0-9]{0,31}(?:,[a-z][a-z0-9]{0,31}){0,31})";
        // A game's files are fetched here too when it is installed, so every kind asset() stores is allowed.
        return "GET".equals(method) && (path.matches("/v1/estimate(?:\\?" + estimate + "(?:&" + estimate + ")*)?")
                || path.matches("/v1/jobs/j-[A-Za-z0-9_-]{1,100}/bundle")
                || path.matches("/v1/jobs/j-[A-Za-z0-9_-]{1,100}/assets/[a-z0-9][a-z0-9-]{0,100}\\.(png|webp|json|wav)"));
    }
}
