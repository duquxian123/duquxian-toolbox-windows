#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <d3d11.h>
#include <fcntl.h>
#include <io.h>
#include <roapi.h>
#include <winstring.h>
#include <wrl/client.h>
#include <windows.foundation.h>
#include <windows.graphics.capture.h>
#include <windows.graphics.capture.interop.h>
#include <windows.graphics.directx.direct3d11.interop.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <cstdlib>
#include <cstdio>
#include <cstring>
#include <cwchar>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

using Microsoft::WRL::ComPtr;

namespace capture_api = ABI::Windows::Graphics::Capture;
namespace directx_api = ABI::Windows::Graphics::DirectX;
namespace direct3d11_api = ABI::Windows::Graphics::DirectX::Direct3D11;
namespace foundation_api = ABI::Windows::Foundation;
using dxgi_access =
    Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess;

namespace {
constexpr uint32_t PROTOCOL_MAGIC = 0x31504757;
constexpr uint32_t PROTOCOL_CAPTURE = 1;
constexpr size_t MAX_MONITORS = 16;
constexpr size_t MAX_IMAGE_BYTES = 512u * 1024u * 1024u;
constexpr DWORD FIRST_FRAME_TIMEOUT_MS = 1200;
constexpr GUID FRAME_ARRIVED_HANDLER_IID = {
    0x51a947f7,
    0x79cf,
    0x5a3e,
    {0xa3, 0xa5, 0x12, 0x89, 0xcf, 0xa6, 0xdf, 0xe8},
};

std::mutex g_d3d_mutex;
bool g_force_gdi = false;

struct CaptureError : std::runtime_error {
  using std::runtime_error::runtime_error;
};

[[noreturn]] void fail_hr(HRESULT hr, const char* operation) {
  char buffer[160];
  std::snprintf(
      buffer,
      sizeof(buffer),
      "%s failed (HRESULT 0x%08X)",
      operation,
      static_cast<unsigned>(hr));
  throw CaptureError(buffer);
}

void check_hr(HRESULT hr, const char* operation) {
  if (FAILED(hr)) {
    fail_hr(hr, operation);
  }
}

class HStringValue {
 public:
  explicit HStringValue(const wchar_t* value) {
    check_hr(
        WindowsCreateString(
            value,
            static_cast<UINT32>(std::wcslen(value)),
            &value_),
        "WindowsCreateString");
  }

  ~HStringValue() {
    if (value_) {
      WindowsDeleteString(value_);
    }
  }

  HStringValue(const HStringValue&) = delete;
  HStringValue& operator=(const HStringValue&) = delete;

  HSTRING get() const { return value_; }

 private:
  HSTRING value_ = nullptr;
};

void log_line(const std::string& message) {
  wchar_t tempPath[MAX_PATH]{};
  const DWORD tempLength =
      GetTempPathW(ARRAYSIZE(tempPath), tempPath);
  if (tempLength == 0 || tempLength >= ARRAYSIZE(tempPath)) {
    return;
  }
  const std::wstring logPath =
      std::wstring(tempPath, tempLength) + L"wgc-capture.log";
  HANDLE file = CreateFileW(
      logPath.c_str(),
      FILE_APPEND_DATA,
      FILE_SHARE_READ | FILE_SHARE_WRITE,
      nullptr,
      OPEN_ALWAYS,
      FILE_ATTRIBUTE_NORMAL,
      nullptr);
  if (file == INVALID_HANDLE_VALUE) {
    return;
  }
  SYSTEMTIME time{};
  GetLocalTime(&time);
  char line[1024];
  const int length = std::snprintf(
      line,
      sizeof(line),
      "%04u-%02u-%02u %02u:%02u:%02u.%03u %s\r\n",
      time.wYear,
      time.wMonth,
      time.wDay,
      time.wHour,
      time.wMinute,
      time.wSecond,
      time.wMilliseconds,
      message.c_str());
  if (length > 0) {
    DWORD written = 0;
    WriteFile(
        file,
        line,
        static_cast<DWORD>(
            std::min<size_t>(static_cast<size_t>(length), sizeof(line) - 1)),
        &written,
        nullptr);
  }
  CloseHandle(file);
}

std::string hr_text(HRESULT hr) {
  char buffer[48];
  std::snprintf(
      buffer,
      sizeof(buffer),
      "HRESULT 0x%08X",
      static_cast<unsigned>(hr));
  return buffer;
}

struct MonitorInfo {
  HMONITOR handle = nullptr;
  RECT bounds{};
  std::wstring device;
};

BOOL CALLBACK enum_monitor(
    HMONITOR monitor,
    HDC,
    LPRECT,
    LPARAM context) {
  auto* monitors = reinterpret_cast<std::vector<MonitorInfo>*>(context);
  MONITORINFOEXW info{};
  info.cbSize = sizeof(info);
  if (!GetMonitorInfoW(monitor, &info)) {
    return TRUE;
  }
  MonitorInfo item;
  item.handle = monitor;
  item.bounds = info.rcMonitor;
  item.device = info.szDevice;
  monitors->push_back(std::move(item));
  return monitors->size() < MAX_MONITORS ? TRUE : FALSE;
}

std::vector<MonitorInfo> enumerate_monitors() {
  std::vector<MonitorInfo> monitors;
  EnumDisplayMonitors(nullptr, nullptr, enum_monitor, LPARAM(&monitors));
  return monitors;
}

bool same_monitor_layout(
    const std::vector<MonitorInfo>& first,
    const std::vector<MonitorInfo>& second) {
  if (first.size() != second.size()) {
    return false;
  }
  for (size_t index = 0; index < first.size(); index += 1) {
    if (first[index].handle != second[index].handle ||
        first[index].bounds.left != second[index].bounds.left ||
        first[index].bounds.top != second[index].bounds.top ||
        first[index].bounds.right != second[index].bounds.right ||
        first[index].bounds.bottom != second[index].bounds.bottom) {
      return false;
    }
  }
  return true;
}

struct CapturedImage {
  RECT bounds{};
  uint32_t width = 0;
  uint32_t height = 0;
  uint32_t stride = 0;
  bool gdi = false;
  std::vector<uint8_t> pixels;
};

bool capture_gdi(const RECT& bounds, CapturedImage* output) {
  const int width = bounds.right - bounds.left;
  const int height = bounds.bottom - bounds.top;
  if (width <= 0 || height <= 0) {
    return false;
  }

  HDC screen = GetDC(nullptr);
  if (!screen) {
    return false;
  }
  HDC memory = CreateCompatibleDC(screen);
  if (!memory) {
    ReleaseDC(nullptr, screen);
    return false;
  }

  BITMAPINFO info{};
  info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  info.bmiHeader.biWidth = width;
  info.bmiHeader.biHeight = -height;
  info.bmiHeader.biPlanes = 1;
  info.bmiHeader.biBitCount = 32;
  info.bmiHeader.biCompression = BI_RGB;
  void* bits = nullptr;
  HBITMAP bitmap = CreateDIBSection(
      screen,
      &info,
      DIB_RGB_COLORS,
      &bits,
      nullptr,
      0);
  if (!bitmap || !bits) {
    DeleteDC(memory);
    ReleaseDC(nullptr, screen);
    return false;
  }

  HGDIOBJ previous = SelectObject(memory, bitmap);
  const BOOL copied = BitBlt(
      memory,
      0,
      0,
      width,
      height,
      screen,
      bounds.left,
      bounds.top,
      SRCCOPY | CAPTUREBLT);
  if (!copied) {
    SelectObject(memory, previous);
    DeleteObject(bitmap);
    DeleteDC(memory);
    ReleaseDC(nullptr, screen);
    return false;
  }

  const size_t stride = static_cast<size_t>(width) * 4;
  output->bounds = bounds;
  output->width = static_cast<uint32_t>(width);
  output->height = static_cast<uint32_t>(height);
  output->stride = static_cast<uint32_t>(stride);
  output->gdi = true;
  output->pixels.resize(stride * static_cast<size_t>(height));
  std::memcpy(output->pixels.data(), bits, output->pixels.size());
  SelectObject(memory, previous);
  DeleteObject(bitmap);
  DeleteDC(memory);
  ReleaseDC(nullptr, screen);
  return true;
}

class CaptureEngine;
class MonitorCapture;

class FrameArrivedHandler final
    : public foundation_api::ITypedEventHandler<
          capture_api::Direct3D11CaptureFramePool*,
          IInspectable*> {
 public:
  explicit FrameArrivedHandler(MonitorCapture* owner) : owner_(owner) {}

  HRESULT STDMETHODCALLTYPE QueryInterface(
      REFIID riid,
      void** value) override {
    if (!value) {
      return E_POINTER;
    }
    if (IsEqualIID(riid, IID_IUnknown) ||
        IsEqualIID(riid, IID_IAgileObject) ||
        IsEqualIID(riid, FRAME_ARRIVED_HANDLER_IID)) {
      *value = static_cast<foundation_api::ITypedEventHandler<
          capture_api::Direct3D11CaptureFramePool*,
          IInspectable*>*>(this);
      AddRef();
      return S_OK;
    }
    *value = nullptr;
    return E_NOINTERFACE;
  }

  ULONG STDMETHODCALLTYPE AddRef() override {
    return static_cast<ULONG>(++references_);
  }

  ULONG STDMETHODCALLTYPE Release() override {
    const ULONG remaining =
        static_cast<ULONG>(--references_);
    if (remaining == 0) {
      delete this;
    }
    return remaining;
  }

  HRESULT STDMETHODCALLTYPE Invoke(
      capture_api::IDirect3D11CaptureFramePool* sender,
      IInspectable*) override;

 private:
  ~FrameArrivedHandler() = default;
  std::atomic<ULONG> references_{1};
  MonitorCapture* owner_;
};

class MonitorCapture {
 public:
  MonitorCapture(CaptureEngine* engine, MonitorInfo info)
      : engine_(engine), info_(std::move(info)) {}

  ~MonitorCapture() { Shutdown(); }

  bool Initialize();
  void Shutdown();
  bool Snapshot(CapturedImage* output);
  bool OnFrame(capture_api::IDirect3D11CaptureFramePool* sender);

  const MonitorInfo& info() const { return info_; }
  bool wgc_ready() const { return wgc_ready_; }

 private:
  bool CopyLatestFrame(
      capture_api::IDirect3D11CaptureFramePool* sender);
  bool SnapshotWgc(CapturedImage* output);

  CaptureEngine* engine_;
  MonitorInfo info_;
  bool wgc_ready_ = false;
  ComPtr<capture_api::IGraphicsCaptureItem> item_;
  ComPtr<capture_api::IDirect3D11CaptureFramePool> pool_;
  ComPtr<capture_api::IGraphicsCaptureSession> session_;
  ComPtr<FrameArrivedHandler> handler_;
  EventRegistrationToken token_{};
  bool subscribed_ = false;
  std::mutex mutex_;
  std::condition_variable frame_ready_;
  ComPtr<ID3D11Texture2D> latest_;
  uint64_t sequence_ = 0;
};

class CaptureEngine {
 public:
  CaptureEngine() = default;
  ~CaptureEngine() { Shutdown(); }

  void Initialize();
  bool CaptureAll(
      std::vector<CapturedImage>* images,
      std::string* error);
  void Shutdown();

  ID3D11Device* device() const { return device_.Get(); }
  ID3D11DeviceContext* context() const { return context_.Get(); }
  bool wgc_available() const { return wgc_available_; }

 private:
  friend class MonitorCapture;
  bool Reconcile();
  bool CreateDevice();
  bool CreateCaptureFactory();

  bool initialized_ = false;
  bool wgc_available_ = true;
  ComPtr<ID3D11Device> device_;
  ComPtr<ID3D11DeviceContext> context_;
  ComPtr<direct3d11_api::IDirect3DDevice> graphics_device_;
  ComPtr<IGraphicsCaptureItemInterop> item_interop_;
  ComPtr<capture_api::IDirect3D11CaptureFramePoolStatics2> pool_statics_;
  std::vector<MonitorInfo> layout_;
  std::vector<std::unique_ptr<MonitorCapture>> monitors_;
};

HRESULT FrameArrivedHandler::Invoke(
    capture_api::IDirect3D11CaptureFramePool* sender,
    IInspectable*) {
  if (!owner_) {
    return S_OK;
  }
  try {
    return owner_->OnFrame(sender) ? S_OK : E_FAIL;
  } catch (...) {
    return E_FAIL;
  }
}

bool CaptureEngine::CreateDevice() {
  constexpr D3D_FEATURE_LEVEL levels[] = {
      D3D_FEATURE_LEVEL_11_1,
      D3D_FEATURE_LEVEL_11_0,
      D3D_FEATURE_LEVEL_10_1,
      D3D_FEATURE_LEVEL_10_0,
  };
  D3D_FEATURE_LEVEL selected{};
  HRESULT hr = D3D11CreateDevice(
      nullptr,
      D3D_DRIVER_TYPE_HARDWARE,
      nullptr,
      D3D11_CREATE_DEVICE_BGRA_SUPPORT,
      levels,
      ARRAYSIZE(levels),
      D3D11_SDK_VERSION,
      &device_,
      &selected,
      &context_);
  if (hr == E_INVALIDARG) {
    hr = D3D11CreateDevice(
        nullptr,
        D3D_DRIVER_TYPE_HARDWARE,
        nullptr,
        D3D11_CREATE_DEVICE_BGRA_SUPPORT,
        levels + 1,
        ARRAYSIZE(levels) - 1,
        D3D11_SDK_VERSION,
        &device_,
        &selected,
        &context_);
  }
  if (FAILED(hr)) {
    log_line("D3D11CreateDevice failed: " + hr_text(hr));
    return false;
  }

  ComPtr<IDXGIDevice> dxgi_device;
  hr = device_.As(&dxgi_device);
  if (FAILED(hr)) {
    log_line("IDXGIDevice query failed: " + hr_text(hr));
    return false;
  }
  ComPtr<IInspectable> graphics_device;
  hr = CreateDirect3D11DeviceFromDXGIDevice(
      dxgi_device.Get(),
      graphics_device.GetAddressOf());
  if (FAILED(hr)) {
    log_line("CreateDirect3D11DeviceFromDXGIDevice failed: " + hr_text(hr));
    return false;
  }
  hr = graphics_device.As(&graphics_device_);
  if (FAILED(hr)) {
    log_line("IDirect3DDevice query failed: " + hr_text(hr));
    return false;
  }
  return true;
}

bool CaptureEngine::CreateCaptureFactory() {
  HStringValue item_class(L"Windows.Graphics.Capture.GraphicsCaptureItem");
  HStringValue pool_class(
      L"Windows.Graphics.Capture.Direct3D11CaptureFramePool");
  HRESULT hr = RoGetActivationFactory(
      item_class.get(),
      IID_PPV_ARGS(item_interop_.GetAddressOf()));
  if (FAILED(hr)) {
    log_line("GraphicsCaptureItem activation failed: " + hr_text(hr));
    return false;
  }
  hr = RoGetActivationFactory(
      pool_class.get(),
      IID_PPV_ARGS(pool_statics_.GetAddressOf()));
  if (FAILED(hr)) {
    log_line("CaptureFramePool activation failed: " + hr_text(hr));
    return false;
  }
  return true;
}

void CaptureEngine::Initialize() {
  if (initialized_) {
    return;
  }
  initialized_ = true;
  if (g_force_gdi) {
    wgc_available_ = false;
  } else {
    if (!CreateDevice()) {
      wgc_available_ = false;
    } else if (!CreateCaptureFactory()) {
      wgc_available_ = false;
    }
  }
  Reconcile();
  log_line(
      "capture engine ready; monitors=" + std::to_string(monitors_.size()) +
      " wgc=" + (wgc_available_ ? "true" : "false"));
}

bool CaptureEngine::Reconcile() {
  std::vector<MonitorInfo> next = enumerate_monitors();
  if (next.empty()) {
    monitors_.clear();
    layout_.clear();
    return false;
  }
  if (same_monitor_layout(layout_, next) && monitors_.size() == next.size()) {
    return true;
  }

  monitors_.clear();
  layout_ = next;
  for (const MonitorInfo& info : next) {
    auto monitor = std::make_unique<MonitorCapture>(this, info);
    if (!monitor->Initialize()) {
      log_line(
          "monitor WGC unavailable; using GDI for " +
          std::to_string(info.bounds.left) + "," +
          std::to_string(info.bounds.top));
    }
    monitors_.push_back(std::move(monitor));
  }
  return !monitors_.empty();
}

bool CaptureEngine::CaptureAll(
    std::vector<CapturedImage>* images,
    std::string* error) {
  if (!Reconcile()) {
    *error = "No active monitors";
    return false;
  }
  images->clear();
  images->reserve(monitors_.size());
  for (const auto& monitor : monitors_) {
    CapturedImage image;
    bool captured = false;
    if (monitor->wgc_ready()) {
      captured = monitor->Snapshot(&image);
    }
    if (!captured) {
      captured = capture_gdi(monitor->info().bounds, &image);
    }
    if (!captured) {
      *error = "Failed to capture monitor";
      return false;
    }
    images->push_back(std::move(image));
  }
  return true;
}

void CaptureEngine::Shutdown() {
  monitors_.clear();
  layout_.clear();
  item_interop_.Reset();
  pool_statics_.Reset();
  graphics_device_.Reset();
  context_.Reset();
  device_.Reset();
}

bool MonitorCapture::Initialize() {
  if (!engine_->wgc_available()) {
    return false;
  }
  try {
    HRESULT hr = engine_->item_interop_->CreateForMonitor(
        info_.handle,
        IID_PPV_ARGS(item_.GetAddressOf()));
    check_hr(hr, "CreateForMonitor");

    ABI::Windows::Graphics::SizeInt32 size{};
    check_hr(item_->get_Size(&size), "GraphicsCaptureItem::get_Size");
    check_hr(
        engine_->pool_statics_->CreateFreeThreaded(
            engine_->graphics_device_.Get(),
            directx_api::DirectXPixelFormat_B8G8R8A8UIntNormalized,
            2,
            size,
            pool_.GetAddressOf()),
        "CreateFreeThreaded");
    check_hr(
        pool_->CreateCaptureSession(
            item_.Get(),
            session_.GetAddressOf()),
        "CreateCaptureSession");

    ComPtr<capture_api::IGraphicsCaptureSession2> session2;
    check_hr(session_.As(&session2), "IGraphicsCaptureSession2");
    check_hr(
        session2->put_IsCursorCaptureEnabled(FALSE),
        "put_IsCursorCaptureEnabled");

    ComPtr<capture_api::IGraphicsCaptureSession3> session3;
    check_hr(session_.As(&session3), "IGraphicsCaptureSession3");
    check_hr(
        session3->put_IsBorderRequired(FALSE),
        "put_IsBorderRequired");

    handler_ = new FrameArrivedHandler(this);
    check_hr(
        pool_->add_FrameArrived(handler_.Get(), &token_),
        "add_FrameArrived");
    subscribed_ = true;
    check_hr(session_->StartCapture(), "StartCapture");
    wgc_ready_ = true;

    std::unique_lock lock(mutex_);
    if (!frame_ready_.wait_for(
            lock,
            std::chrono::milliseconds(FIRST_FRAME_TIMEOUT_MS),
            [this] { return sequence_ > 0; })) {
      wgc_ready_ = false;
      Shutdown();
      return false;
    }
    return true;
  } catch (const std::exception& error) {
    log_line(
        "monitor " + std::to_string(info_.bounds.left) + "," +
        std::to_string(info_.bounds.top) + " WGC init failed: " +
        error.what());
    wgc_ready_ = false;
    Shutdown();
    return false;
  }
}

void MonitorCapture::Shutdown() {
  wgc_ready_ = false;
  if (pool_ && subscribed_) {
    pool_->remove_FrameArrived(token_);
    subscribed_ = false;
  }
  if (session_) {
    ComPtr<foundation_api::IClosable> closable;
    if (SUCCEEDED(session_.As(&closable))) {
      closable->Close();
    }
  }
  if (pool_) {
    ComPtr<foundation_api::IClosable> closable;
    if (SUCCEEDED(pool_.As(&closable))) {
      closable->Close();
    }
  }
  handler_.Reset();
  session_.Reset();
  pool_.Reset();
  item_.Reset();
  {
    std::lock_guard lock(mutex_);
    latest_.Reset();
    sequence_ = 0;
  }
}

bool MonitorCapture::OnFrame(
    capture_api::IDirect3D11CaptureFramePool* sender) {
  if (!wgc_ready_ && !sender) {
    return false;
  }
  try {
    return CopyLatestFrame(sender);
  } catch (const std::exception& error) {
    log_line(
        "monitor frame copy failed " +
        std::to_string(info_.bounds.left) + "," +
        std::to_string(info_.bounds.top) + ": " + error.what());
    return false;
  }
}

bool MonitorCapture::CopyLatestFrame(
    capture_api::IDirect3D11CaptureFramePool* sender) {
  ComPtr<capture_api::IDirect3D11CaptureFrame> frame;
  HRESULT hr = sender->TryGetNextFrame(frame.GetAddressOf());
  if (FAILED(hr) || !frame) {
    return true;
  }

  ComPtr<direct3d11_api::IDirect3DSurface> surface;
  hr = frame->get_Surface(surface.GetAddressOf());
  if (FAILED(hr) || !surface) {
    return false;
  }
  ComPtr<dxgi_access> access;
  hr = surface.As(&access);
  if (FAILED(hr)) {
    return false;
  }
  ComPtr<ID3D11Texture2D> source;
  hr = access->GetInterface(
      IID_PPV_ARGS(source.GetAddressOf()));
  if (FAILED(hr) || !source) {
    return false;
  }

  D3D11_TEXTURE2D_DESC source_desc{};
  source->GetDesc(&source_desc);
  std::lock_guard d3d_lock(g_d3d_mutex);
  bool recreate = !latest_;
  if (latest_) {
    D3D11_TEXTURE2D_DESC existing{};
    latest_->GetDesc(&existing);
    recreate =
        existing.Width != source_desc.Width ||
        existing.Height != source_desc.Height ||
        existing.Format != source_desc.Format;
  }
  if (recreate) {
    D3D11_TEXTURE2D_DESC desc = source_desc;
    desc.Usage = D3D11_USAGE_DEFAULT;
    desc.CPUAccessFlags = 0;
    desc.BindFlags = D3D11_BIND_SHADER_RESOURCE;
    desc.MiscFlags = 0;
    ComPtr<ID3D11Texture2D> replacement;
    hr = engine_->device()->CreateTexture2D(
        &desc,
        nullptr,
        replacement.GetAddressOf());
    if (FAILED(hr)) {
      return false;
    }
    latest_ = std::move(replacement);
  }
  engine_->context()->CopyResource(latest_.Get(), source.Get());
  {
    std::lock_guard lock(mutex_);
    sequence_ += 1;
    frame_ready_.notify_all();
  }
  return true;
}

bool MonitorCapture::SnapshotWgc(CapturedImage* output) {
  ComPtr<ID3D11Texture2D> source;
  {
    std::lock_guard d3d_lock(g_d3d_mutex);
    if (!latest_) {
      return false;
    }
    D3D11_TEXTURE2D_DESC desc{};
    latest_->GetDesc(&desc);
    desc.Usage = D3D11_USAGE_STAGING;
    desc.BindFlags = 0;
    desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    desc.MiscFlags = 0;
    ComPtr<ID3D11Texture2D> staging;
    HRESULT hr = engine_->device()->CreateTexture2D(
        &desc,
        nullptr,
        staging.GetAddressOf());
    if (FAILED(hr)) {
      return false;
    }
    engine_->context()->CopyResource(staging.Get(), latest_.Get());
    D3D11_MAPPED_SUBRESOURCE mapped{};
    hr = engine_->context()->Map(
        staging.Get(),
        0,
        D3D11_MAP_READ,
        0,
        &mapped);
    if (FAILED(hr)) {
      return false;
    }
    const uint32_t stride = desc.Width * 4;
    output->bounds = info_.bounds;
    output->width = desc.Width;
    output->height = desc.Height;
    output->stride = stride;
    output->gdi = false;
    output->pixels.resize(
        static_cast<size_t>(stride) * desc.Height);
    for (uint32_t row = 0; row < desc.Height; row += 1) {
      std::memcpy(
          output->pixels.data() + static_cast<size_t>(row) * stride,
          static_cast<const uint8_t*>(mapped.pData) +
              static_cast<size_t>(row) * mapped.RowPitch,
          stride);
    }
    engine_->context()->Unmap(staging.Get(), 0);
  }
  return true;
}

bool MonitorCapture::Snapshot(CapturedImage* output) {
  if (!wgc_ready_) {
    return false;
  }
  return SnapshotWgc(output);
}

bool read_exact(HANDLE handle, void* data, DWORD length) {
  auto* cursor = static_cast<uint8_t*>(data);
  DWORD remaining = length;
  while (remaining > 0) {
    DWORD read = 0;
    if (!ReadFile(handle, cursor, remaining, &read, nullptr) || read == 0) {
      return false;
    }
    cursor += read;
    remaining -= read;
  }
  return true;
}

bool write_exact(HANDLE handle, const void* data, size_t length) {
  const auto* cursor = static_cast<const uint8_t*>(data);
  while (length > 0) {
    const DWORD chunk = static_cast<DWORD>(
        std::min<size_t>(length, 1024u * 1024u));
    DWORD written = 0;
    if (!WriteFile(handle, cursor, chunk, &written, nullptr) ||
        written == 0) {
      return false;
    }
    cursor += written;
    length -= written;
  }
  return true;
}

#pragma pack(push, 1)
struct Request {
  uint32_t magic;
  uint32_t command;
};

struct ResponseHeader {
  uint32_t magic;
  int32_t status;
  uint32_t total_length;
  uint32_t count;
  uint32_t message_length;
};

struct MonitorHeader {
  int32_t left;
  int32_t top;
  uint32_t width;
  uint32_t height;
  uint32_t stride;
  uint32_t data_length;
  uint32_t flags;
};
#pragma pack(pop)

bool write_error(HANDLE output, const std::string& message) {
  ResponseHeader header{
      PROTOCOL_MAGIC,
      1,
      static_cast<uint32_t>(sizeof(ResponseHeader) + message.size()),
      0,
      static_cast<uint32_t>(message.size()),
  };
  return write_exact(output, &header, sizeof(header)) &&
      write_exact(output, message.data(), message.size());
}

bool write_images(
    HANDLE output,
    const std::vector<CapturedImage>& images) {
  size_t totalLength = sizeof(ResponseHeader);
  for (const CapturedImage& image : images) {
    if (image.pixels.empty() ||
        image.pixels.size() > MAX_IMAGE_BYTES) {
      return false;
    }
    totalLength += sizeof(MonitorHeader) + image.pixels.size();
  }
  if (totalLength > UINT32_MAX) {
    return false;
  }
  ResponseHeader header{
      PROTOCOL_MAGIC,
      0,
      static_cast<uint32_t>(totalLength),
      static_cast<uint32_t>(images.size()),
      0,
  };
  if (!write_exact(output, &header, sizeof(header))) {
    return false;
  }
  for (const CapturedImage& image : images) {
    MonitorHeader monitor{
        image.bounds.left,
        image.bounds.top,
        image.width,
        image.height,
        image.stride,
        static_cast<uint32_t>(image.pixels.size()),
        image.gdi ? 1u : 0u,
    };
    if (!write_exact(output, &monitor, sizeof(monitor)) ||
        !write_exact(
            output,
            image.pixels.data(),
            image.pixels.size())) {
      return false;
    }
  }
  return true;
}

void start_parent_watchdog(DWORD parent_pid) {
  if (!parent_pid) {
    return;
  }
  HANDLE parent = OpenProcess(SYNCHRONIZE, FALSE, parent_pid);
  if (!parent) {
    return;
  }
  std::thread([parent] {
    WaitForSingleObject(parent, INFINITE);
    ExitProcess(0);
  }).detach();
}

DWORD parse_parent_pid(int argc, char** argv) {
  for (int index = 1; index + 1 < argc; index += 1) {
    if (std::strcmp(argv[index], "--parent") == 0) {
      return static_cast<DWORD>(std::strtoul(argv[index + 1], nullptr, 10));
    }
  }
  return 0;
}

bool has_flag(int argc, char** argv, const char* flag) {
  for (int index = 1; index < argc; index += 1) {
    if (std::strcmp(argv[index], flag) == 0) {
      return true;
    }
  }
  return false;
}

}  // namespace

int main(int argc, char** argv) {
  _setmode(_fileno(stdin), _O_BINARY);
  _setmode(_fileno(stdout), _O_BINARY);
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  g_force_gdi = has_flag(argc, argv, "--force-gdi");
  start_parent_watchdog(parse_parent_pid(argc, argv));

  const HRESULT ro_result = RoInitialize(RO_INIT_MULTITHREADED);
  if (FAILED(ro_result) && ro_result != RPC_E_CHANGED_MODE) {
    log_line("RoInitialize failed: " + hr_text(ro_result));
    return 1;
  }

  HANDLE input = GetStdHandle(STD_INPUT_HANDLE);
  HANDLE output = GetStdHandle(STD_OUTPUT_HANDLE);
  if (input == INVALID_HANDLE_VALUE ||
      output == INVALID_HANDLE_VALUE) {
    return 1;
  }

  CaptureEngine engine;
  engine.Initialize();
  Request request{};
  while (read_exact(input, &request, sizeof(request))) {
    if (request.magic != PROTOCOL_MAGIC ||
        request.command != PROTOCOL_CAPTURE) {
      if (!write_error(output, "Invalid capture request")) {
        break;
      }
      continue;
    }
    std::vector<CapturedImage> images;
    std::string error;
    if (!engine.CaptureAll(&images, &error)) {
      if (!write_error(output, error)) {
        break;
      }
      continue;
    }
    if (!write_images(output, images)) {
      break;
    }
  }

  engine.Shutdown();
  if (SUCCEEDED(ro_result)) {
    RoUninitialize();
  }
  return 0;
}
