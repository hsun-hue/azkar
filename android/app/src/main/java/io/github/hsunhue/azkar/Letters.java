package io.github.hsunhue.azkar;

import java.util.List;
import java.util.TreeSet;

/**
 * What the model hears, per letter. Each of the model's 251 units is one letter of the skeleton the counting works
 * on (short vowels, shadda and sukun dropped; a few marks mapped, as listener.js's skelPush), or none (the blank, a
 * bare vowel). Summed per letter, a frame of the model's probabilities says how likely each letter is being heard
 * right now; class 0 is "nothing new". Plain Java with no Android parts, so it can be checked on a computer.
 */
public final class Letters {
    private static final String SHORT = "ًٌٍَُِّْ";
    private static final String DROP = "ڇؙ۪ۜ";
    private static final String SMAP_FROM = "ں۾ٲـآ", SMAP_TO = "نمءاا";

    /** the letters, in class order: class i + 1 is letters.charAt(i) */
    public final String letters;
    public final int classes, blank, units;
    private final int[] unitClass;

    public Letters(List<String> unitList, int blank) {
        this.blank = blank;
        this.units = unitList.size();
        TreeSet<String> set = new TreeSet<>();
        String[] sk = new String[units];
        for (int i = 0; i < units; i++) {
            sk[i] = i == blank ? "" : skeleton(unitList.get(i));
            if (!sk[i].isEmpty()) set.add(sk[i]);
        }
        StringBuilder b = new StringBuilder();
        for (String s : set) b.append(s);
        letters = b.toString();
        classes = letters.length() + 1;
        unitClass = new int[units];
        for (int i = 0; i < units; i++) unitClass[i] = sk[i].isEmpty() ? 0 : letters.indexOf(sk[i]) + 1;
    }

    /** a unit's letters, as skelPush keeps them */
    public static String skeleton(String u) {
        StringBuilder out = new StringBuilder();
        for (int k = 0; k < u.length(); k++) {
            char ch = u.charAt(k);
            if (SHORT.indexOf(ch) >= 0 || DROP.indexOf(ch) >= 0 || Character.isWhitespace(ch)) continue;
            int m = SMAP_FROM.indexOf(ch);
            if (m >= 0) ch = SMAP_TO.charAt(m);
            if (out.length() > 0 && out.charAt(out.length() - 1) == ch) continue;
            out.append(ch);
        }
        return out.toString();
    }

    public int classOf(int unit) { return unitClass[unit]; }

    /**
     * One frame: the model's log-probabilities over its units (lp[off .. off + units)) to log-probabilities over the
     * letters (out[outOff .. outOff + classes)). Returns the frame's most likely unit.
     */
    public int collapse(float[] lp, int off, float[] out, int outOff, double[] scratch) {
        java.util.Arrays.fill(scratch, 0, classes, 0.0);
        int best = 0;
        float bv = Float.NEGATIVE_INFINITY;
        for (int v = 0; v < units; v++) {
            float x = lp[off + v];
            scratch[unitClass[v]] += Math.exp(x);
            if (x > bv) { bv = x; best = v; }
        }
        for (int c = 0; c < classes; c++) out[outOff + c] = (float) Math.log(Math.max(scratch[c], 1e-12));
        return best;
    }
}
