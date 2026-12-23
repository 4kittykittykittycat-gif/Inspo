/** Prints what float and double comparisons do, NaN included. The compiled program has to print what Java prints. */
public class NanCompare {
    static float z = 0; static float f(String s) { return s.equals("NaN") ? z / z : s.equals("Infinity") ? 1 / z : s.equals("-Infinity") ? -1 / z : 0f; }
    static int n, bad;
    static void is(String what, boolean got, boolean want) { n++; if (got != want) { bad++; System.out.println("WRONG " + what + " got " + got); } }
    static String iff(float a, float b) { String s = ""; if (a > b) s += ">"; if (a >= b) s += "G"; if (a < b) s += "<"; if (a <= b) s += "L"; if (a == b) s += "="; if (a != b) s += "!"; if (!(a > b)) s += "n>"; if (!(a >= b)) s += "nG"; if (!(a < b)) s += "n<"; if (!(a <= b)) s += "nL"; return s; }
    static String iff(double a, double b) { String s = ""; if (a > b) s += ">"; if (a >= b) s += "G"; if (a < b) s += "<"; if (a <= b) s += "L"; if (a == b) s += "="; if (a != b) s += "!"; if (!(a > b)) s += "n>"; if (!(a >= b)) s += "nG"; if (!(a < b)) s += "n<"; if (!(a <= b)) s += "nL"; return s; }
    static int loop(float a, float b) { int k = 0; while (a - b >= 180.0F) { b += 360.0F; if (++k > 50) return -1; } while (a - b < -180.0F) { b -= 360.0F; if (++k > 50) return -1; } return k; }
    static int doLoop(double a) { int k = 0; do { a += 1; k++; } while (a < 5 && k < 50); return k; }
    static int tern(float a, float b) { return a < b ? 1 : a > b ? 2 : 3; }
    static boolean both(float a, float b, boolean c) { return a > b || c && a <= b; }
    static boolean andd(float a, float b, boolean c) { return a > b && c; }
    static String mix(float a, double b, boolean c) { if (a > 0 || b < 0) { return "x"; } else if (c && !(b >= 1)) { return "y"; } return "z"; }
    static float fric(float sum, int k) { return sum / k; }
    static String status(float fr) { if (fr > 0.0F) { return "land"; } return "air"; }
    public static void main(String[] args) {
        float[] v = {f("NaN"), 0f, -0f, 1f, -1f, f("Infinity"), f("-Infinity"), 180f, 360.5f}; StringBuilder o = new StringBuilder();
        for (float a : v) for (float b : v) { o.append(iff(a, b)).append(iff((double) a, (double) b)).append(loop(a, b)).append(tern(a, b)).append(both(a, b, true)).append(both(a, b, false)).append(andd(a, b, true)).append(mix(a, b, true)).append(Float.compare(a, b)).append(Double.compare(a, b)).append(Math.max(a, b)).append(Math.min(a, b)).append(a > b).append(a <= b).append('\n'); }
        for (float a : v) o.append(doLoop(a)).append(status(a)).append(status(fric(0, 0))).append((int) a).append((a == a)).append(a != a).append('\n');
        System.out.println(o); System.out.println("friction " + status(fric(f("0"), 0)));
    }
}
