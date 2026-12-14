import SwiftUI

@main
struct JetourConnectApp: App {
    var body: some Scene {
        WindowGroup {
            MainTabsView()
                .preferredColorScheme(.dark)
        }
    }
}

enum JetourTheme {
    static let background = Color(red: 7 / 255, green: 16 / 255, blue: 22 / 255)
    static let panel = Color(red: 17 / 255, green: 31 / 255, blue: 39 / 255)
    static let panelRaised = Color(red: 23 / 255, green: 39 / 255, blue: 47 / 255)
    static let line = Color(red: 42 / 255, green: 60 / 255, blue: 69 / 255)
    static let green = Color(red: 0 / 255, green: 232 / 255, blue: 138 / 255)
    static let cyan = Color(red: 25 / 255, green: 203 / 255, blue: 224 / 255)
    static let amber = Color(red: 255 / 255, green: 189 / 255, blue: 69 / 255)
    static let muted = Color(red: 145 / 255, green: 164 / 255, blue: 175 / 255)
}

struct AppCard<Content: View>: View {
    let content: Content

    init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    var body: some View {
        content
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(LinearGradient(colors: [JetourTheme.panelRaised, JetourTheme.panel], startPoint: .topLeading, endPoint: .bottomTrailing))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(JetourTheme.line, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 18))
    }
}

struct ScreenTitle: View {
    let title: String
    var subtitle: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.system(size: 27, weight: .bold, design: .rounded))
            if let subtitle { Text(subtitle).font(.subheadline).foregroundStyle(JetourTheme.muted) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 8)
    }
}

struct DemoLabel: View {
    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(JetourTheme.amber).frame(width: 6, height: 6)
            Text("ДЕМО · API StarLine ещё не подключён")
        }
        .font(.caption2.weight(.medium))
        .foregroundStyle(JetourTheme.amber)
        .padding(.horizontal, 10).padding(.vertical, 7)
        .background(JetourTheme.amber.opacity(0.09), in: Capsule())
    }
}

struct MainTabsView: View {
    var body: some View {
        TabView {
            DashboardView().tabItem { Label("Авто", systemImage: "car.side.fill") }
            WarmupsView().tabItem { Label("Прогревы", systemImage: "thermometer.snowflake") }
            TelemetryView().tabItem { Label("Данные", systemImage: "chart.xyaxis.line") }
            ScenariosView().tabItem { Label("Сценарии", systemImage: "slider.horizontal.3") }
            EventsView().tabItem { Label("События", systemImage: "clock.arrow.circlepath") }
        }
        .tint(JetourTheme.green)
        .background(JetourTheme.background)
    }
}

