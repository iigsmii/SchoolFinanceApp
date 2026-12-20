import React from 'react';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message ? String(error.message) : 'خطای پیش‌بینی‌نشده در نمایش صفحه رخ داد.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[App ErrorBoundary]', error, info.componentStack);
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  handleReload = () => {
    try {
      window.location.reload();
    } catch {
      this.setState({ hasError: false, errorMessage: '' });
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#f8f5f9] flex items-center justify-center p-4" dir="rtl">
        <div className="w-full max-w-md bg-white rounded-3xl border border-rose-200 shadow-xl p-6 space-y-4 text-center">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-black text-[#341648]">خطایی در نمایش این صفحه رخ داد</h1>
            <p className="text-xs text-gray-600 leading-6">
              برای جلوگیری از صفحه سفید، می‌توانید بدون بستن برنامه به ادامه کار برگردید یا صفحه را مجدد بارگذاری کنید.
            </p>
            {this.state.errorMessage && (
              <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-100 rounded-xl p-2.5 break-words">
                {this.state.errorMessage}
              </p>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            <button
              type="button"
              onClick={this.handleRecover}
              className="flex-1 py-3 px-4 rounded-xl bg-[#62205f] text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all"
            >
              <Home className="w-4 h-4" />
              <span>بازگشت به برنامه</span>
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 py-3 px-4 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all"
            >
              <RotateCcw className="w-4 h-4" />
              <span>بارگذاری مجدد</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
