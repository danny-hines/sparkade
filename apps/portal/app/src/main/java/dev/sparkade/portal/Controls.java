package dev.sparkade.portal;

/** Where raw controller reports come from: {"buttons":[...],"axes":[x,y]}, or null
 * while no controller is connected. Used from the main thread. */
interface Controls {
    interface Listener { void onReport(String state); }

    void resume();
    void pause();
    void destroy();
    void retry();
    /** One line for the device settings panel. */
    String status();
}
