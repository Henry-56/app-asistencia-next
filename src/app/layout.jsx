import './globals.css';
import { Toaster } from 'react-hot-toast';

export const metadata = {
  title: 'Sistema de Asistencias',
  description: 'Sistema de asistencias con QR y geolocalización',
};

export default function RootLayout({ children }) {
  return (
    <html lang="es">
      <body>
        <Toaster
          position="top-center"
          toastOptions={{
            duration: 4000,
            style: { background: '#333', color: '#fff' },
          }}
        />
        {children}
      </body>
    </html>
  );
}
