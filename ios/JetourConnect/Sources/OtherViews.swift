import SwiftUI

struct ScenariosView: View {
    private let scenarios: [(String, String, String, Color)] = [
        ("Холод", "Подготовка к зимней поездке", "snowflake", JetourTheme.cyan),
        ("Жара", "Охлаждение салона", "sun.max.fill", JetourTheme.amber),
        ("Комфорт", "Настройки ежедневных поездок", "leaf.fill", JetourTheme.green)
    ]
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    ScreenTitle(title: "Сценарии", subtitle: "Быстрые настройки автомобиля")
                    ForEach(scenarios, id: \.0) { item in
                        AppCard {
                            HStack(spacing: 14) {
                                Image(systemName: item.2).font(.title2).foregroundStyle(item.3).frame(width: 38)
                                VStack(alignment: .leading, spacing: 4) { Text(item.0).font(.headline); Text(item.1).font(.caption).foregroundStyle(JetourTheme.muted) }
                                Spacer(); Image(systemName: "chevron.right").foregroundStyle(JetourTheme.muted)
                            }
                        }
                    }
                    DemoLabel()
                }.padding(.horizontal, 16)
            }.background(JetourTheme.background.ignoresSafeArea()).toolbar(.hidden, for: .navigationBar)
        }
    }
}

struct EventsView: View {
    private let events: [(String, String, String)] = [
        ("08:43", "Охрана включена", "lock.fill"),
        ("08:30", "Дистанционный запуск", "engine.combustion.fill"),
        ("08:30", "Сценарий «Холод»", "snowflake"),
        ("08:12", "Охрана снята", "lock.open")
    ]
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    ScreenTitle(title: "События", subtitle: "История автомобиля · демо")
                    AppCard { VStack(spacing: 0) {
                        ForEach(events, id: \.0) { event in
                            HStack(spacing: 14) {
                                Text(event.0).font(.caption.monospacedDigit()).foregroundStyle(JetourTheme.muted).frame(width: 48, alignment: .leading)
                                Image(systemName: event.2).foregroundStyle(JetourTheme.green).frame(width: 22)
                                Text(event.1).font(.subheadline); Spacer()
                            }.padding(.vertical, 13)
                            if event.0 != events.last?.0 { Divider().overlay(JetourTheme.line) }
                        }
                    } }
                    DemoLabel()
                }.padding(.horizontal, 16)
            }.background(JetourTheme.background.ignoresSafeArea()).toolbar(.hidden, for: .navigationBar)
        }
    }
}

