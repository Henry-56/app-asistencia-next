import { z } from 'zod';

/**
 * Schema for user registration
 */
export const registerSchema = z.object({
  full_name: z
    .string()
    .min(2, 'Nombre muy corto (minimo 2 caracteres)')
    .max(100, 'Nombre muy largo (maximo 100 caracteres)')
    .trim(),
  email: z
    .string()
    .email('Email invalido')
    .optional()
    .nullable(),
  role: z
    .enum(['ADMIN', 'COLABORADOR', 'PRACTICANTE'], {
      errorMap: () => ({ message: 'Rol debe ser ADMIN, COLABORADOR o PRACTICANTE' }),
    })
    .optional(),
});

/**
 * Schema for user login
 */
export const loginSchema = z.object({
  login_code: z
    .string()
    .length(4, 'Codigo de login debe tener exactamente 4 caracteres')
    .regex(/^[A-Z0-9]{4}$/, 'Codigo debe contener solo letras mayusculas y numeros'),
});
