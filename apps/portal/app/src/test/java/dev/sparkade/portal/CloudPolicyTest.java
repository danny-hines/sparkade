package dev.sparkade.portal;

import org.junit.Test;
import static org.junit.Assert.*;

public class CloudPolicyTest {
    @Test public void permitsOnlyKioskProtocol() {
        assertTrue(CloudPolicy.cloudRequest("POST", "/v1/jobs"));
        assertTrue(CloudPolicy.cloudRequest("GET", "/v1/estimate?photo=1&archetype=shooter"));
        assertTrue(CloudPolicy.cloudRequest("GET", "/v1/jobs/j-abc/assets/story-intro.png"));
        assertTrue(CloudPolicy.cloudRequest("POST", "/v1/jobs/j-abc/cancel"));
        // An estimate also names the game types this build can play.
        assertTrue(CloudPolicy.cloudRequest("GET",
                "/v1/estimate?photo=1&archetype=platformer&playable=platformer,shooter,platformer2"));
        assertTrue(CloudPolicy.cloudRequest("GET", "/v1/estimate?playable=platformer2"));
        // As this build sends it (playableArchetypeIds), the parts of a type included.
        assertTrue(CloudPolicy.cloudRequest("GET", "/v1/estimate?archetype=racing&playable=platformer,shooter,adventure,"
                + "hshooter,fighter,racing,platformer2,shooter2,hshooter2,fighter2,racing2,adventure2,racing2planes,racing2tailored,racing2creatures"));
        for (String query : new String[]{"playable=", "playable=Platformer", "playable=a,,b", "playable=a%2Cb",
                "playable=a,b&redirect=https://evil.example", "playable=../secret"})
            assertFalse(query, CloudPolicy.cloudRequest("GET", "/v1/estimate?" + query));
        for (String path : new String[]{"https://evil.example/v1/jobs", "//evil.example/v1/jobs",
                "/api/generation/session", "/api/kiosk/registration", "/v1/jobs/../secret",
                "/v1/jobs/j-abc/assets/../../secret", "/v1/jobs/j-abc/assets/%2e%2e.png",
                "/v1/estimate?redirect=https://evil.example", "/v1/jobs#fragment"}) {
            assertFalse(path, CloudPolicy.cloudRequest("GET", path));
            assertFalse(path, CloudPolicy.cloudRequest("POST", path));
        }
        assertFalse(CloudPolicy.cloudRequest("DELETE", "/v1/jobs"));
    }
    @Test public void rejectsFilesystemEscapesAndPrivateAssets() {
        assertTrue(CloudPolicy.asset("fighter-player-atlas.png"));
        assertTrue(CloudPolicy.gameId("g-example"));
        assertTrue(CloudPolicy.asset("platformer2-hero.json"));
        assertTrue(CloudPolicy.asset("platformer2-music-level.wav"));
        assertTrue(CloudPolicy.asset("shooter2-ground-level1-piece1.webp"));
        assertEquals("image/png", CloudPolicy.assetMime("fighter-player-atlas.png"));
        assertEquals("application/json", CloudPolicy.assetMime("platformer2-hero.json"));
        assertEquals("audio/wav", CloudPolicy.assetMime("platformer2-music-level.wav"));
        assertEquals("image/webp", CloudPolicy.assetMime("shooter2-ground-level1-piece1.webp"));
        for (String name : new String[]{"index.html", "shell.js", "notes.txt", "hero.json.exe", "hero.JSON", "a/b.wav", "roll.webp.exe"})
            assertFalse(name, CloudPolicy.asset(name));
        // Installing a game downloads each file through cloudRequest: every
        // kind a game may store must be fetchable, and nothing else.
        for (String name : new String[]{"fighter-player-atlas.png", "platformer2-hero.json", "platformer2-music-level.wav", "shooter2-roll.webp", "hshooter2-walls-level-1-piece-1.webp", "fighter2-opponent-1.webp", "fighter2-art.json", "fighter2-music-level-1.wav", "racing2-sky-level-1.webp", "racing2-art.json", "racing2-music-level-1.wav", "adventure2-ground-area-1-world-2.webp"}) {
            assertTrue(name, CloudPolicy.asset(name));
            assertTrue(name, CloudPolicy.cloudRequest("GET", "/v1/jobs/j-abc/assets/" + name));
        }
        for (String name : new String[]{"index.html", "shell.js", "hero.json.exe", "hero.JSON"})
            assertFalse(name, CloudPolicy.cloudRequest("GET", "/v1/jobs/j-abc/assets/" + name));
        assertFalse(CloudPolicy.asset(".reference.png"));
        assertFalse(CloudPolicy.asset("../key-art.png"));
        assertFalse(CloudPolicy.gameId("../kiosk-identity.enc"));
    }
}
