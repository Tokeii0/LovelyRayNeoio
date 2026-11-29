package com.rayneo.airuntime.bridge;

public final class AudioRecorderBridge {
    public AudioRecorderBridge() {}

    public static abstract class AudioRecorderAdapter {
        public AudioRecorderAdapter() {}

        public abstract boolean onCreate();
        public abstract boolean onDestroy();
        public abstract boolean onStart();
        public abstract boolean onPause();
        public abstract boolean onResume();
        public abstract boolean onStop();

        public final void notifyRecordStart() {}
        public final void notifyRecordStop() {}
        public final void notifyRecordData(byte[] byteArray) {}
        public final void notifyRecordDataWithVpu(byte[] audio, boolean vpuOn) {}
        public final void notifyRecordDataWithVpuVad(byte[] audio, boolean vpuOn, boolean vadStart) {}
    }
}
