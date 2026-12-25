package cl.juan.iptv.claude;

/** Operaciones de color de las portadas dibujadas. */
final class Paleta {
    /** Mezcla con negro. */
    static int oscuro(int c, double q) { return 0xFF000000 | ((int) (((c >> 16) & 255) * q) << 16) | ((int) (((c >> 8) & 255) * q) << 8) | (int) ((c & 255) * q); }
}
