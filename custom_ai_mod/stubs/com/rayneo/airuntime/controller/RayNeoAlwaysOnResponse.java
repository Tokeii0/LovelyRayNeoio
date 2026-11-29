package com.rayneo.airuntime.controller;

public final class RayNeoAlwaysOnResponse {
    private String role = "";
    private String text = "";
    private String roundId = "";
    private boolean finished = false;

    public RayNeoAlwaysOnResponse() {}

    public final String getRole() { return role; }
    public final void setRole(String v) { this.role = v == null ? "" : v; }

    public final String getText() { return text; }
    public final void setText(String v) { this.text = v == null ? "" : v; }

    public final String getRoundId() { return roundId; }
    public final void setRoundId(String v) { this.roundId = v == null ? "" : v; }

    public final boolean getFinished() { return finished; }
    public final void setFinished(boolean v) { this.finished = v; }
}
