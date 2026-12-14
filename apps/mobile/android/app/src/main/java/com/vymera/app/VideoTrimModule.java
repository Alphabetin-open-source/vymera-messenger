package com.vymera.app;

import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.media.MediaMuxer;
import android.net.Uri;

import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;

import java.io.File;
import java.nio.ByteBuffer;
import java.util.HashMap;
import java.util.Map;

/**
 * Trim an MP4/3GP clip to [startMs, endMs] without re-encoding (WhatsApp-style status clip).
 */
public class VideoTrimModule extends ReactContextBaseJavaModule {
    public VideoTrimModule(ReactApplicationContext ctx) {
        super(ctx);
    }

    @Override
    public String getName() {
        return "VymeraVideoTrim";
    }

    @ReactMethod
    public void trim(String inputUri, double startMs, double endMs, Promise promise) {
        new Thread(() -> {
            MediaExtractor extractor = null;
            MediaMuxer muxer = null;
            try {
                long startUs = Math.max(0L, (long) (startMs * 1000.0));
                long endUs = Math.max(startUs + 500_000L, (long) (endMs * 1000.0));
                String path = resolvePath(inputUri);
                if (path == null) {
                    promise.reject("ENOENT", "Could not open that video");
                    return;
                }

                File out = new File(
                    getReactApplicationContext().getCacheDir(),
                    "status-trim-" + System.currentTimeMillis() + ".mp4"
                );

                extractor = new MediaExtractor();
                extractor.setDataSource(path);

                int trackCount = extractor.getTrackCount();
                muxer = new MediaMuxer(out.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
                Map<Integer, Integer> indexMap = new HashMap<>();

                for (int i = 0; i < trackCount; i++) {
                    MediaFormat format = extractor.getTrackFormat(i);
                    String mime = format.getString(MediaFormat.KEY_MIME);
                    if (mime == null) continue;
                    if (mime.startsWith("video/") || mime.startsWith("audio/")) {
                        extractor.selectTrack(i);
                        int dst = muxer.addTrack(format);
                        indexMap.put(i, dst);
                    }
                }
                if (indexMap.isEmpty()) {
                    promise.reject("ENOTRACK", "No audio/video track found");
                    return;
                }

                muxer.start();
                ByteBuffer buffer = ByteBuffer.allocate(1024 * 1024);
                MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();

                for (Map.Entry<Integer, Integer> e : indexMap.entrySet()) {
                    int src = e.getKey();
                    int dst = e.getValue();
                    extractor.unselectTrack(src);
                    extractor.selectTrack(src);
                    extractor.seekTo(startUs, MediaExtractor.SEEK_TO_CLOSEST_SYNC);

                    while (true) {
                        info.offset = 0;
                        info.size = extractor.readSampleData(buffer, 0);
                        if (info.size < 0) break;
                        long sampleTime = extractor.getSampleTime();
                        if (sampleTime > endUs) break;
                        if (sampleTime >= startUs) {
                            info.presentationTimeUs = sampleTime - startUs;
                            info.flags = extractor.getSampleFlags();
                            muxer.writeSampleData(dst, buffer, info);
                        }
                        extractor.advance();
                    }
                    extractor.unselectTrack(src);
                }

                muxer.stop();
                muxer.release();
                muxer = null;
                extractor.release();
                extractor = null;

                // duration of trimmed clip
                long durationMs = Math.max(1000L, (endUs - startUs) / 1000L);
                try {
                    MediaMetadataRetriever mmr = new MediaMetadataRetriever();
                    mmr.setDataSource(out.getAbsolutePath());
                    String d = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                    mmr.release();
                    if (d != null) durationMs = Long.parseLong(d);
                } catch (Exception ignored) {}

                promise.resolve("file://" + out.getAbsolutePath() + "|" + durationMs);
            } catch (Exception ex) {
                promise.reject("ETRIM", ex.getMessage() == null ? "Trim failed" : ex.getMessage());
            } finally {
                try { if (muxer != null) muxer.release(); } catch (Exception ignored) {}
                try { if (extractor != null) extractor.release(); } catch (Exception ignored) {}
            }
        }, "vymera-video-trim").start();
    }

    private String resolvePath(String inputUri) {
        if (inputUri == null) return null;
        if (inputUri.startsWith("file://")) return Uri.parse(inputUri).getPath();
        if (inputUri.startsWith("/")) return inputUri;
        // content:// — copy to cache first
        try {
            Uri uri = Uri.parse(inputUri);
            File tmp = new File(
                getReactApplicationContext().getCacheDir(),
                "status-src-" + System.currentTimeMillis() + ".mp4"
            );
            try (java.io.InputStream in = getReactApplicationContext().getContentResolver().openInputStream(uri);
                 java.io.FileOutputStream out = new java.io.FileOutputStream(tmp)) {
                if (in == null) return null;
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            return tmp.getAbsolutePath();
        } catch (Exception e) {
            return null;
        }
    }
}
