import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || 'Unexpected UI error' };
  }

  componentDidCatch(error, info) {
    console.error('ChessReview UI Error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#302e2b] text-[#e8e6e3] p-6">
          <div className="max-w-md w-full rounded-xl bg-[#262421] border border-[#45423d] p-6 text-center space-y-3 shadow-2xl">
            <h2 className="font-display font-bold text-lg text-white">Something went wrong</h2>
            <p className="text-xs text-[#a7a49e] font-mono break-words">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="cc-btn-primary px-5 py-2 rounded-lg text-sm"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
