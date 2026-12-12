import '../styles/globals.css';
import Navbar from '../components/Navbar';
import { WalletProvider } from '../context/WalletContext';

export default function App({ Component, pageProps }) {
  return (
    <WalletProvider>
      <div className="min-h-screen flex flex-col bg-gray-50">
        <Navbar />
        <main className="flex-1">
          <Component {...pageProps} />
        </main>
      </div>
    </WalletProvider>
  );
}
