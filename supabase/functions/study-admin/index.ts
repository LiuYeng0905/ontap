import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {status, headers: {...cors, "Content-Type": "application/json"}});
const validPassword = (p: unknown): p is string =>
  typeof p === "string" && p.length >= 9 && p.length <= 128;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, {headers:cors});
  if (req.method !== "POST") return reply({error:"Phương thức không hợp lệ."},405);
  const token = req.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return reply({error:"Vui lòng đăng nhập."},401);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return reply({error:"Máy chủ chưa cấu hình."},503);
  const admin = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  try {
    const {data: auth, error: authError} = await admin.auth.getUser(token);
    if (authError || !auth.user) return reply({error:"Phiên đăng nhập không hợp lệ."},401);
    const {data: caller,error: callerError} = await admin.from("study_accounts").select("*").eq("id",auth.user.id).single();
    if (callerError || !caller?.active) return reply({error:"Tài khoản chưa được cấp hoặc đã bị khóa."},403);
    const body = await req.json();
    if (body.action === "change_password") {
      if (!validPassword(body.password)) return reply({error:"Mật khẩu mới phải có 9–128 ký tự."},400);
      // Verify the current password to prevent a stolen session changing credentials.
      if (typeof body.current_password !== "string" || body.current_password === body.password) return reply({error:"Nhập mật khẩu hiện tại và mật khẩu mới khác nhau."},400);
      const anon = Deno.env.get("SUPABASE_ANON_KEY");
      if (!anon || !auth.user.email) return reply({error:"Máy chủ chưa cấu hình."},503);
      const verifier = createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
      const {error: check} = await verifier.auth.signInWithPassword({email:auth.user.email,password:body.current_password});
      if (check) return reply({error:"Mật khẩu hiện tại không đúng."},400);
      const {error} = await admin.auth.admin.updateUserById(caller.id,{password:body.password});
      if (error) return reply({error:"Không đổi được mật khẩu."},400);
      const {error: dbError} = await admin.from("study_accounts").update({must_change:false}).eq("id",caller.id);
      if (dbError) return reply({error:"Mật khẩu đã đổi nhưng chưa cập nhật trạng thái. Liên hệ Admin."},500);
      return reply({ok:true});
    }
    if (caller.role !== "admin" || caller.must_change) return reply({error:"Bạn không có quyền quản trị."},403);
    if (body.action === "list") {
      const {data,error} = await admin.from("study_accounts").select("id,email,full_name,student_code,role,active,must_change,created_at").order("created_at",{ascending:false});
      return error ? reply({error:"Không tải được danh sách."},500) : reply({accounts:data});
    }
    if (body.action === "create") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const name = typeof body.full_name === "string" ? body.full_name.trim() : "";
      const code = typeof body.student_code === "string" ? body.student_code.trim() : "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254 || !name || name.length>120 || !code || code.length>50 || !validPassword(body.password))
        return reply({error:"Kiểm tra email, họ tên, MSSV và mật khẩu tối thiểu 9 ký tự."},400);
      const {data,error} = await admin.auth.admin.createUser({email,password:body.password,email_confirm:true});
      if (error || !data.user) return reply({error:"Không tạo được tài khoản. Kiểm tra email đã tồn tại."},400);
      const {error: profileError} = await admin.from("study_accounts").insert({id:data.user.id,email,full_name:name,student_code:code,role:"student",active:true,must_change:true});
      if (profileError) {
        await admin.auth.admin.deleteUser(data.user.id);
        return reply({error:"Không tạo được hồ sơ. Kiểm tra mã sinh viên trùng."},400);
      }
      return reply({ok:true},201);
    }
    if (!["set_active","reset_password","delete_student"].includes(body.action)) return reply({error:"Thao tác không hợp lệ."},400);
    if (typeof body.id !== "string") return reply({error:"Thiếu tài khoản."},400);
    const {data: target,error: targetError} = await admin.from("study_accounts").select("id,role,active,email").eq("id",body.id).single();
    if (targetError || !target || target.role !== "student") return reply({error:"Chỉ được quản lý tài khoản sinh viên."},403);
    if (body.action === "delete_student") {
      if (caller.id === target.id || typeof body.confirm_email !== "string" || body.confirm_email.trim().toLowerCase() !== target.email.toLowerCase()) return reply({error:"Thông tin xác nhận xóa không khớp."},400);
      // Revoke access first; active JWTs cannot pass the RLS profile checks.
      const {error: lockError} = await admin.from("study_accounts").update({active:false}).eq("id",target.id).eq("role","student");
      if (lockError) return reply({error:"Không thể khóa tài khoản trước khi xóa."},500);
      const {error} = await admin.auth.admin.deleteUser(target.id,false);
      if (error) return reply({error:"Chưa xóa được tài khoản; tài khoản đã bị khóa. Kiểm tra và thử lại."},500);
      return reply({ok:true});
    }
    if (body.action === "set_active") {
      if (typeof body.active !== "boolean") return reply({error:"Trạng thái không hợp lệ."},400);
      const {error} = await admin.from("study_accounts").update({active:body.active}).eq("id",target.id);
      return error ? reply({error:"Không cập nhật được tài khoản."},500) : reply({ok:true});
    }
    if (!validPassword(body.password)) return reply({error:"Mật khẩu tạm thời phải có 9–128 ký tự."},400);
    const {error: guardError} = await admin.from("study_accounts").update({must_change:true}).eq("id",target.id);
    if (guardError) return reply({error:"Không cập nhật được trạng thái."},500);
    const {error} = await admin.auth.admin.updateUserById(target.id,{password:body.password});
    return error ? reply({error:"Không đặt lại được mật khẩu; tài khoản đang yêu cầu đổi mật khẩu."},400) : reply({ok:true});
  } catch {
    return reply({error:"Yêu cầu không hợp lệ hoặc máy chủ gặp lỗi."},500);
  }
});
