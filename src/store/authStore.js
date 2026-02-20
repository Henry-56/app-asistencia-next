import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const useAuthStore = create(
    persist(
        (set) => ({
            user: null,
            loading: false,

            login: async (loginCode) => {
                set({ loading: true });
                try {
                    const res = await fetch('/api/auth/login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ login_code: loginCode }),
                        credentials: 'include',
                    });

                    const data = await res.json();

                    if (!res.ok) {
                        const error = new Error(data.message || 'Login failed');
                        error.response = { data, status: res.status };
                        throw error;
                    }

                    // Token ahora viene en httpOnly cookie, no en response body
                    set({ user: data.user, loading: false });

                    return data.user;
                } catch (error) {
                    set({ loading: false });
                    throw error;
                }
            },

            register: async (userData) => {
                const res = await fetch('/api/auth/register', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(userData),
                    credentials: 'include',
                });

                const data = await res.json();

                if (!res.ok) {
                    const error = new Error(data.message || 'Register failed');
                    error.response = { data, status: res.status };
                    throw error;
                }

                return data.data;
            },

            logout: async () => {
                try {
                    // Llamar endpoint de logout para invalidar cookie y auditar
                    await fetch('/api/auth/logout', {
                        method: 'POST',
                        credentials: 'include',
                    });
                } catch (error) {
                    console.error('Logout error:', error);
                } finally {
                    // Limpiar estado y redirigir
                    set({ user: null });
                    window.location.href = '/';
                }
            },

            fetchMe: async () => {
                set({ loading: true });
                try {
                    const res = await fetch('/api/auth/me', {
                        credentials: 'include',
                    });

                    const data = await res.json();

                    if (!res.ok) {
                        throw new Error(data.message || 'Fetch me failed');
                    }

                    set({ user: data.user, loading: false });
                } catch (error) {
                    console.error('FetchMe Error:', error);
                    set({ user: null, loading: false });
                }
            },
        }),
        {
            name: 'auth-storage',
            partialize: (state) => ({ user: state.user }),
        }
    )
);
