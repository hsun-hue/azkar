package io.github.hsunhue.azkar;

import java.util.Calendar;
import java.util.TimeZone;

/**
 * The page's prayer times (index.html prayerTimes), worked out by the phone itself, so that when the place changes
 * with the app closed (the owner travelling) the widgets and the prayer notifications follow at once. Same formulas,
 * same order of operations, so the times agree with the page's to the millisecond (checked on a computer against it).
 *
 * Plain Java with no Android parts.
 */
public final class PrayerTimes {
    /** in the order the page and the widgets use */
    public static final String[] KEYS = {"fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"};

    private PrayerTimes() {}

    private static double rad(double d) { return d * Math.PI / 180; }
    private static double deg(double r) { return r * 180 / Math.PI; }
    private static double fixH(double h) { return ((h % 24) + 24) % 24; }

    /** the sun's declination and the equation of time (hours) at Julian day jd */
    private static double[] sunPos(double jd) {
        double D = jd - 2451545.0, g = rad((357.529 + 0.98560028 * D) % 360), q = (280.459 + 0.98564736 * D) % 360;
        double L = rad((q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) % 360), e = rad(23.439 - 0.00000036 * D);
        double RA = deg(Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L))) / 15;
        double eqt = q / 15 - fixH(RA);
        if (eqt > 12) eqt -= 24;
        if (eqt < -12) eqt += 24;
        return new double[] {Math.asin(Math.sin(e) * Math.sin(L)), eqt};
    }

    /**
     * Fajr, sunrise, Dhuhr, ʿAṣr, Maghrib and ʿIshāʾ (epoch ms) on the local date y-m-d (m from 1) in tz. ishaAngle
     * below zero: ʿIshāʾ that many minutes after Maghrib (Umm al-Qura, Qatar), 30 more in Ramaḍān.
     */
    public static long[] compute(int y, int m, int d, double latDeg, double lng, double fajrAngle, double ishaAngle,
                                 double asrFactor, TimeZone tz, boolean ramadan) {
        int Y = m <= 2 ? y - 1 : y, M = m <= 2 ? m + 12 : m;
        double A = Math.floor(Y / 100.0), B = 2 - A + Math.floor(A / 4);
        double lat = rad(latDeg);
        double jd0 = Math.floor(365.25 * (Y + 4716)) + Math.floor(30.6001 * (M + 1)) + d + B - 1524.5 - lng / 360;
        Calendar noon = Calendar.getInstance(tz);
        noon.clear();
        noon.set(y, m - 1, d, 12, 0, 0);
        double tzH = tz.getOffset(noon.getTimeInMillis()) / 3600000.0;
        double fa = fajrAngle == 0 || Double.isNaN(fajrAngle) ? 15 : fajrAngle;
        double ia = ishaAngle > 0 ? ishaAngle : 17;
        double af = asrFactor == 0 || Double.isNaN(asrFactor) ? 1 : asrFactor;
        double[] t = {5, 6, 12, 13, 18, 19.5};
        for (int i = 0; i < 2; i++) {
            double[] n = new double[6];
            n[0] = at(jd0, lat, fa, t[0], true);
            n[1] = at(jd0, lat, 0.833, t[1], true);
            n[2] = mid(jd0, t[2]);
            n[3] = asr(jd0, lat, af, t[3]);
            n[4] = at(jd0, lat, 0.833, t[4], false);
            n[5] = at(jd0, lat, ia, t[5], false);
            t = n;
        }
        if (ishaAngle < 0) t[5] = t[4] + (-ishaAngle + (ramadan ? 30 : 0)) / 60;
        Calendar midnight = Calendar.getInstance(tz);
        midnight.clear();
        midnight.set(y, m - 1, d, 0, 0, 0);
        double base = midnight.getTimeInMillis();
        long[] out = new long[6];
        for (int k = 0; k < 6; k++) out[k] = (long) (base + (t[k] + tzH - lng / 15) * 3600000);
        return out;
    }

    private static double mid(double jd0, double t) { return fixH(12 - sunPos(jd0 + t / 24)[1]); }

    private static double at(double jd0, double lat, double angle, double t, boolean before) {
        double decl = sunPos(jd0 + t / 24)[0];
        double v = (-Math.sin(rad(angle)) - Math.sin(decl) * Math.sin(lat)) / (Math.cos(decl) * Math.cos(lat));
        double h = deg(Math.acos(Math.max(-1, Math.min(1, v)))) / 15;
        return mid(jd0, t) + (before ? -h : h);
    }

    private static double asr(double jd0, double lat, double f, double t) {
        double decl = sunPos(jd0 + t / 24)[0];
        return at(jd0, lat, -deg(Math.atan(1 / (f + Math.tan(Math.abs(lat - decl))))), t, false);
    }

    /** great-circle distance in km, as the page's kmBetween */
    public static double km(double a, double b, double c, double d) {
        double x = rad(c - a), y = rad(d - b);
        double h = Math.pow(Math.sin(x / 2), 2) + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.pow(Math.sin(y / 2), 2);
        return 2 * 6371 * Math.asin(Math.sqrt(h));
    }
}
