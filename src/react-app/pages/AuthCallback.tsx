import { useEffect } from "react";
import { useNavigate } from "react-router";
import { supabase } from "@/lib/supabase";

export default function AuthCallback() {
  const navigate = useNavigate();

  useEffect(() => {
    // Handle the OAuth callback
    const handleAuthCallback = async () => {
      const { error } = await supabase.auth.getSession();

      if (error) {
        sessionStorage.removeItem("ilhh:post-auth-event-admin");
        console.error("Auth callback error:", error);
        navigate("/");
        return;
      }

      // Redirect to membership page after successful auth
      const nyeReturn=sessionStorage.getItem("ilhh:post-auth-event-admin");
      sessionStorage.removeItem("ilhh:post-auth-event-admin");
      navigate(nyeReturn==="nye-gate"?"/event-admin/nye/gate":nyeReturn==="nye"?"/event-admin/nye":"/membership");
    };

    handleAuthCallback();
  }, [navigate]);

  return (
    <div className="min-h-screen bg-black flex items-center justify-center">
      <div className="text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-neon-red mx-auto mb-4"></div>
        <p className="text-white font-heading">Authenticating...</p>
      </div>
    </div>
  );
}
