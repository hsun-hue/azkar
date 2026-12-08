package io.github.hsunhue.azkar;

/**
 * The listener's features, exactly as the page's listener (listener.js) and azkar_counter.py compute them: Kaldi
 * filter banks (80 bins, povey window, pre-emphasis 0.97, 512-point FFT, snip edges, no dither) over 16 kHz samples
 * in [-1, 1], streamed: audio goes in as it arrives, 10 ms frames come out as soon as each is whole.
 *
 * Plain Java with no Android parts, so it can be checked on a computer against the page's numbers.
 */
public final class Fbank {
    public static final int SR = 16000, FL = 400, FS = 160, NFFT = 512, NB = 80, PAD = 120;
    public static final double EPS = 1.1920928955078125e-07;
    public static final float LOG_EPS = (float) Math.log(EPS);

    private static final double[] WIN = new double[FL];
    private static final int[] BANK_START = new int[NB];
    private static final double[][] BANK_W = new double[NB][];
    private static final double[] COS = new double[NFFT / 2], SIN = new double[NFFT / 2];
    private static final int[] REV = new int[NFFT];

    static {
        for (int i = 0; i < FL; i++) WIN[i] = Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FL - 1)), 0.85);
        double low = 20.0, high = SR / 2.0 - 400.0, w = (double) SR / NFFT, ml = mel(low), mh = mel(high), d = (mh - ml) / (NB + 1);
        for (int b = 0; b < NB; b++) {
            double l = ml + b * d, c = ml + (b + 1) * d, r = ml + (b + 2) * d;
            double[] vals = new double[NFFT / 2];
            for (int k = 0; k < NFFT / 2; k++) {
                double m = mel(w * k);
                vals[k] = Math.max(0, Math.min((m - l) / (c - l), (r - m) / (r - c)));
            }
            int a = 0;
            while (a < vals.length && !(vals[a] > 0)) a++;
            int z = vals.length - 1;
            while (z >= 0 && !(vals[z] > 0)) z--;
            BANK_START[b] = a;
            BANK_W[b] = new double[Math.max(0, z - a + 1)];
            System.arraycopy(vals, a, BANK_W[b], 0, BANK_W[b].length);
        }
        for (int i = 0; i < NFFT / 2; i++) {
            COS[i] = Math.cos((2 * Math.PI * i) / NFFT);
            SIN[i] = -Math.sin((2 * Math.PI * i) / NFFT);
        }
        int bits = Integer.numberOfTrailingZeros(NFFT);
        for (int i = 0; i < NFFT; i++) {
            int r = 0;
            for (int b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
            REV[i] = r;
        }
    }

    private static double mel(double f) { return 1127.0 * Math.log(1.0 + f / 700.0); }

    private final double[] re = new double[NFFT], im = new double[NFFT], fr = new double[FL];

    // audio not yet made into frames; it starts with the listener's 120 samples of silence
    private float[] audio = new float[1 << 15];
    private int aLen = PAD;
    private long base = 0, nextFrame = 0;
    // frames made and not yet taken
    private float[] feats = new float[NB * 256];
    private int fLen = 0;   // in floats

    /** samples in [-1, 1] */
    public void push(float[] x, int off, int n) {
        if (aLen + n > audio.length) {
            float[] a = new float[Math.max(audio.length * 2, aLen + n)];
            System.arraycopy(audio, 0, a, 0, aLen);
            audio = a;
        }
        System.arraycopy(x, off, audio, aLen, n);
        aLen += n;
        long total = base + aLen;
        long avail = total < FL ? 0 : 1 + (total - FL) / FS;
        if (avail > nextFrame) {
            int s = (int) (nextFrame * FS - base);
            int count = (int) (avail - nextFrame);
            ensureFeats(fLen + count * NB);
            for (int f = 0; f < count; f++) frame(audio, s + f * FS, feats, fLen + f * NB);
            fLen += count * NB;
            nextFrame = avail;
            int cut = (int) (nextFrame * FS - base);
            System.arraycopy(audio, cut, audio, 0, aLen - cut);
            aLen -= cut;
            base += cut;
        }
    }

    /** whole frames waiting to be taken */
    public int frames() { return fLen / NB; }

    /** copies frames [0, n) into out (n*80 floats) without taking them */
    public void peek(float[] out, int n) { System.arraycopy(feats, 0, out, 0, n * NB); }

    /** drops the first n frames */
    public void drop(int n) {
        System.arraycopy(feats, n * NB, feats, 0, fLen - n * NB);
        fLen -= n * NB;
    }

    /** at the end: pads what is left (fewer than the model's window) with the quietest value, to n frames */
    public void padTo(int n) {
        ensureFeats(n * NB);
        for (int i = fLen; i < n * NB; i++) feats[i] = LOG_EPS;
        fLen = Math.max(fLen, n * NB);
    }

    private void ensureFeats(int need) {
        if (need <= feats.length) return;
        float[] f = new float[Math.max(feats.length * 2, need)];
        System.arraycopy(feats, 0, f, 0, fLen);
        feats = f;
    }

    private void frame(float[] x, int at, float[] out, int outAt) {
        double mean = 0;
        for (int i = 0; i < FL; i++) { fr[i] = x[at + i]; mean += fr[i]; }
        mean /= FL;
        for (int i = 0; i < FL; i++) fr[i] -= mean;
        for (int i = FL - 1; i > 0; i--) fr[i] -= 0.97 * fr[i - 1];
        fr[0] *= 1 - 0.97;
        for (int i = 0; i < NFFT; i++) { re[i] = i < FL ? fr[i] * WIN[i] : 0; im[i] = 0; }
        fft();
        for (int b = 0; b < NB; b++) {
            int a = BANK_START[b];
            double[] w = BANK_W[b];
            double s = 0;
            for (int k = 0; k < w.length; k++) {
                double p = re[a + k] * re[a + k] + im[a + k] * im[a + k];
                s += p * w[k];
            }
            out[outAt + b] = (float) Math.log(Math.max(s, EPS));
        }
    }

    private void fft() {
        for (int i = 0; i < NFFT; i++) {
            int j = REV[i];
            if (j > i) {
                double t = re[i]; re[i] = re[j]; re[j] = t;
                t = im[i]; im[i] = im[j]; im[j] = t;
            }
        }
        for (int size = 2; size <= NFFT; size <<= 1) {
            int half = size >> 1, step = NFFT / size;
            for (int s = 0; s < NFFT; s += size) {
                for (int k = 0; k < half; k++) {
                    double c = COS[k * step], sn = SIN[k * step];
                    int i = s + k, j = i + half;
                    double tr = re[j] * c - im[j] * sn, ti = re[j] * sn + im[j] * c;
                    re[j] = re[i] - tr; im[j] = im[i] - ti; re[i] += tr; im[i] += ti;
                }
            }
        }
    }
}
