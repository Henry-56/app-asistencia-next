/**
 * Servicio de caché en memoria
 * Mejora performance de reportes y consultas frecuentes
 */

import NodeCache from 'node-cache';

// Cache con TTL de 5 minutos por defecto
const cache = new NodeCache({
    stdTTL: 300, // 5 minutos
    checkperiod: 60, // Verificar cada 60 segundos
    useClones: false // No clonar objetos (mejor performance)
});

/**
 * Obtener valor del cache
 */
export function get(key) {
    try {
        const value = cache.get(key);
        if (value !== undefined) {
            console.debug('Cache HIT', { key });
            return value;
        }
        console.debug('Cache MISS', { key });
        return null;
    } catch (error) {
        console.error('Error obteniendo del cache', { key, error: error.message });
        return null;
    }
}

/**
 * Guardar valor en cache
 */
export function set(key, value, ttl = 300) {
    try {
        cache.set(key, value, ttl);
        console.debug('Cache SET', { key, ttl });
        return true;
    } catch (error) {
        console.error('Error guardando en cache', { key, error: error.message });
        return false;
    }
}

/**
 * Eliminar clave específica
 */
export function del(key) {
    try {
        cache.del(key);
        console.debug('Cache DEL', { key });
        return true;
    } catch (error) {
        console.error('Error eliminando del cache', { key, error: error.message });
        return false;
    }
}

/**
 * Invalidar cache por patrón (ej: "stats_*")
 */
export function invalidate(pattern) {
    try {
        const keys = cache.keys();
        const matchingKeys = keys.filter(k => k.startsWith(pattern.replace('*', '')));

        if (matchingKeys.length > 0) {
            cache.del(matchingKeys);
            console.info('Cache invalidado', { pattern, keysDeleted: matchingKeys.length });
        }

        return matchingKeys.length;
    } catch (error) {
        console.error('Error invalidando cache', { pattern, error: error.message });
        return 0;
    }
}

/**
 * Limpiar todo el cache
 */
export function flush() {
    try {
        cache.flushAll();
        console.info('Cache completamente limpiado');
        return true;
    } catch (error) {
        console.error('Error limpiando cache', { error: error.message });
        return false;
    }
}

/**
 * Obtener estadísticas del cache
 */
export function stats() {
    return cache.getStats();
}
